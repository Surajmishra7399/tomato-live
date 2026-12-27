"""Train chronological, held-out models from recorded Tomato Live operations."""
import argparse
import json
import math
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import brier_score_loss, mean_absolute_error, mean_squared_error
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

FEATURES = ["distance_km", "item_count", "hour", "weekday", "restaurant_orders_hour"]
DEMAND = ["hour", "weekday", "lag_24", "lag_168"]


def distance(row):
    a, b, c, d = map(math.radians, [row.restaurant_lat, row.restaurant_lng, row.customer_lat, row.customer_lng])
    h = math.sin((c-a)/2)**2 + math.cos(a)*math.cos(c)*math.sin((d-b)/2)**2
    return 12742 * math.asin(math.sqrt(min(1, h)))


def export_model(model, features, metrics, residual=None):
    scaler, estimator = model.steps[0][1], model.steps[1][1]
    weights = np.asarray(estimator.coef_).reshape(-1) / scaler.scale_
    intercept = float(np.asarray(estimator.intercept_).reshape(-1)[0] - np.dot(weights, scaler.mean_))
    result = {"features": features, "weights": weights.tolist(), "intercept": intercept, "metrics": metrics}
    if residual is not None:
        result["residual_p90"] = float(residual)
    return result


def regression(frame, features, target, minimum=30):
    frame = frame.dropna(subset=features+[target]).sort_values("created_at")
    if len(frame) < minimum:
        return None
    split = max(1, int(len(frame)*0.8))
    train, test = frame.iloc[:split], frame.iloc[split:]
    model = make_pipeline(StandardScaler(), Ridge(alpha=10))
    model.fit(train[features], train[target])
    predicted = model.predict(test[features])
    actual = test[target].to_numpy()
    metrics = {"mae": float(mean_absolute_error(actual, predicted)),
               "rmse": float(np.sqrt(mean_squared_error(actual, predicted))),
               "train": len(train), "test": len(test)}
    return export_model(model, features, metrics, np.quantile(np.abs(actual-predicted), .9))


def delay_model(frame, threshold):
    frame = frame.dropna(subset=FEATURES+["eta_minutes"]).sort_values("created_at").copy()
    frame["late"] = (frame.eta_minutes > threshold).astype(int)
    if len(frame) < 50:
        return None
    split = int(len(frame)*.8)
    train, test = frame.iloc[:split], frame.iloc[split:]
    if train.late.nunique() < 2 or test.late.nunique() < 2:
        return None
    model = make_pipeline(StandardScaler(), LogisticRegression(max_iter=1000))
    model.fit(train[FEATURES], train.late)
    p = model.predict_proba(test[FEATURES])[:, 1]
    return export_model(model, FEATURES, {"brier": float(brier_score_loss(test.late, p)),
                        "train": len(train), "test": len(test), "threshold_minutes": threshold})


def demand_model(series):
    series = series.sort_index().resample("h").sum()
    if len(series) < 200:
        return None
    frame = pd.DataFrame({"created_at": series.index, "count": series.values,
                          "hour": series.index.hour, "weekday": series.index.dayofweek})
    frame["lag_24"] = frame["count"].shift(24)
    frame["lag_168"] = frame["count"].shift(168)
    return regression(frame, DEMAND, "count", minimum=30)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", default="ml/data/training.json")
    parser.add_argument("--output", default="ml/artifacts/current.json")
    parser.add_argument("--delay-minutes", type=float, default=45)
    args = parser.parse_args()
    data = pd.DataFrame(json.loads(Path(args.input).read_text(encoding="utf-8")))
    models = {}
    if not data.empty:
        for column in ["item_count", "restaurant_orders_hour", "restaurant_lat", "restaurant_lng", "customer_lat", "customer_lng"]:
            data[column] = pd.to_numeric(data[column], errors="coerce")
        local = pd.to_datetime(data.created_at, utc=True).dt.tz_convert("Asia/Kolkata")
        demand = {}
        for key, group in [("city", data)] + list(data.groupby("restaurant_id")):
            times = pd.to_datetime(group.created_at, utc=True).dt.tz_convert("Asia/Kolkata").dt.floor("h")
            series = pd.Series(1, index=pd.DatetimeIndex(times)).groupby(level=0).sum()
            model = demand_model(series)
            if model:
                demand[str(key)] = model
        models["demand"] = demand
        data["hour"], data["weekday"] = local.dt.hour, local.dt.dayofweek
        data["eta_minutes"] = (pd.to_datetime(data.delivered_at, utc=True)-pd.to_datetime(data.created_at, utc=True)).dt.total_seconds()/60
        data["prep_minutes"] = (pd.to_datetime(data.ready_at, utc=True)-pd.to_datetime(data.accepted_at, utc=True)).dt.total_seconds()/60
        valid = data.dropna(subset=["restaurant_lat", "restaurant_lng", "customer_lat", "customer_lng"]).copy()
        valid["distance_km"] = valid.apply(distance, axis=1) if not valid.empty else pd.Series(dtype=float)
        valid = valid[(valid.eta_minutes.isna() | (valid.eta_minutes > 0)) &
                      (valid.prep_minutes.isna() | (valid.prep_minutes > 0))]
        models["eta"] = regression(valid, FEATURES, "eta_minutes")
        models["prep"] = regression(valid, FEATURES, "prep_minutes")
        models["delay"] = delay_model(valid, args.delay_minutes)
    artifact = {"version": datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ"),
                "source": "operational", "timezone": "Asia/Kolkata", "models": models}
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = output.with_suffix(".tmp")
    temporary.write_text(json.dumps(artifact, indent=2, allow_nan=False), encoding="utf-8")
    temporary.replace(output)
    print(json.dumps({"version": artifact["version"], "available": [k for k,v in models.items() if v]}, indent=2))


if __name__ == "__main__":
    main()
