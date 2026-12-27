"""Portable linear models for environments where scientific Python libraries are unavailable."""
import argparse
import json
import math
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

IST = timezone(timedelta(hours=5, minutes=30))
FEATURES = ["distance_km", "item_count", "hour", "weekday", "restaurant_orders_hour"]
DEMAND = ["hour", "weekday", "lag_24", "lag_168"]


def date(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(IST)


def distance(a, b, c, d):
    a, b, c, d = map(math.radians, [a, b, c, d])
    h = math.sin((c-a)/2)**2 + math.cos(a)*math.cos(c)*math.sin((d-b)/2)**2
    return 12742*math.asin(math.sqrt(min(1, max(0, h))))


def solve(matrix, vector):
    rows = [list(row)+[v] for row, v in zip(matrix, vector)]
    n = len(rows)
    for i in range(n):
        pivot = max(range(i, n), key=lambda j: abs(rows[j][i]))
        rows[i], rows[pivot] = rows[pivot], rows[i]
        scale = rows[i][i]
        if abs(scale) < 1e-12:
            raise ValueError("Singular matrix")
        rows[i] = [v/scale for v in rows[i]]
        for j in range(n):
            if j != i:
                scale = rows[j][i]
                rows[j] = [a-scale*b for a, b in zip(rows[j], rows[i])]
    return [r[-1] for r in rows]


def sigmoid(x):
    return 1/(1+math.exp(-max(-35, min(35, x))))


def fit(rows, features, logistic=False, threshold=45):
    # Rows are chronological pairs of feature dictionaries and target values.
    if len(rows) < (50 if logistic else 30):
        return None
    split = int(len(rows)*.8)
    train, test = rows[:split], rows[split:]
    if logistic and len({y for _, y in train}) < 2:
        return None
    means = [sum(x[f] for x, _ in train)/len(train) for f in features]
    scales = [math.sqrt(sum((x[f]-m)**2 for x, _ in train)/len(train)) or 1
              for f, m in zip(features, means)]
    def vector(x):
        return [1]+[(x[f]-m)/s for f, m, s in zip(features, means, scales)]
    samples = [(vector(x), y) for x, y in train]
    n = len(features)+1
    if logistic:
        coef = [0.0]*n
        for _ in range(1500):
            grad = [0.0]*n
            for x, y in samples:
                error = sigmoid(sum(a*b for a, b in zip(coef, x)))-y
                for j in range(n):
                    grad[j] += error*x[j]
            for j in range(n):
                coef[j] -= .1*(grad[j]/len(samples)+(.01*coef[j] if j else 0))
    else:
        matrix = [[sum(x[i]*x[j] for x, _ in samples)+(10 if i == j and i else 0)
                   for j in range(n)] for i in range(n)]
        target = [sum(x[i]*y for x, y in samples) for i in range(n)]
        coef = solve(matrix, target)
    weights = [c/s for c, s in zip(coef[1:], scales)]
    intercept = coef[0]-sum(w*m for w, m in zip(weights, means))
    errors = []
    for x, y in test:
        prediction = intercept+sum(w*x[f] for w, f in zip(weights, features))
        errors.append((sigmoid(prediction) if logistic else prediction)-y)
    metrics = {"train": len(train), "test": len(test)}
    if logistic:
        metrics.update(brier=sum(e*e for e in errors)/len(errors), threshold_minutes=threshold)
    else:
        metrics.update(mae=sum(abs(e) for e in errors)/len(errors),
                       rmse=math.sqrt(sum(e*e for e in errors)/len(errors)))
    result = {"features": features, "weights": weights, "intercept": intercept, "metrics": metrics}
    if not logistic:
        result["residual_p90"] = sorted(abs(e) for e in errors)[max(0, math.ceil(.9*len(errors))-1)]
    return result


def train(records, threshold=45):
    eta, prep, delay = [], [], []
    counts = defaultdict(lambda: defaultdict(int))
    for r in sorted(records, key=lambda x: x["created_at"]):
        t = date(r["created_at"])
        bucket = t.replace(minute=0, second=0, microsecond=0)
        for key in ["city", r["restaurant_id"]]:
            counts[key][bucket] += 1
        coords = [r.get(k) for k in ["restaurant_lat", "restaurant_lng", "customer_lat", "customer_lng"]]
        if any(v is None for v in coords):
            continue
        f = {"distance_km": distance(*map(float, coords)), "item_count": float(r["item_count"]),
             "hour": t.hour, "weekday": t.weekday(), "restaurant_orders_hour": float(r["restaurant_orders_hour"])}
        if r.get("delivered_at"):
            minutes = (date(r["delivered_at"])-t).total_seconds()/60
            if minutes > 0:
                eta.append((f, minutes))
                delay.append((f, int(minutes > threshold)))
        if r.get("accepted_at") and r.get("ready_at"):
            minutes = (date(r["ready_at"])-date(r["accepted_at"])).total_seconds()/60
            if minutes > 0:
                prep.append((f, minutes))
    demand = {}
    for key, buckets in counts.items():
        if not buckets:
            continue
        first, last = min(buckets), max(buckets)
        length = int((last-first).total_seconds()/3600)+1
        if length < 200:
            continue
        values = [buckets.get(first+timedelta(hours=i), 0) for i in range(length)]
        samples = []
        for i in range(168, length):
            t = first+timedelta(hours=i)
            samples.append(({"hour": t.hour, "weekday": t.weekday(), "lag_24": values[i-24],
                             "lag_168": values[i-168]}, values[i]))
        model = fit(samples, DEMAND)
        if model:
            demand[key] = model
    return {"eta": fit(eta, FEATURES), "prep": fit(prep, FEATURES),
            "delay": fit(delay, FEATURES, True, threshold), "demand": demand}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", default="ml/data/training.json")
    parser.add_argument("--output", default="ml/artifacts/current.json")
    parser.add_argument("--delay-minutes", type=float, default=45)
    args = parser.parse_args()
    models = train(json.loads(Path(args.input).read_text(encoding="utf-8")), args.delay_minutes)
    artifact = {"version": datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ"),
                "source": "operational", "timezone": "Asia/Kolkata", "models": models}
    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    temp = output.with_suffix(".tmp")
    temp.write_text(json.dumps(artifact, indent=2, allow_nan=False), encoding="utf-8")
    temp.replace(output)
    print(json.dumps({k: bool(v) for k, v in models.items()}))
