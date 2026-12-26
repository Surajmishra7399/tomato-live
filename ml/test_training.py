"""Synthetic fixtures exercise the training pipeline only."""
import unittest
from datetime import datetime, timedelta, timezone
from train_stdlib import train


class TrainingTest(unittest.TestCase):
    def test_synthetic_models(self):
        start = datetime(2025, 1, 1, tzinfo=timezone.utc)
        rows = []
        for i in range(420):
            t = start+timedelta(hours=i)
            duration = 30+(i % 20)*2
            rows.append({"restaurant_id": "synthetic", "created_at": t.isoformat(),
                         "restaurant_lat": 23.26, "restaurant_lng": 77.41,
                         "customer_lat": 23.26+(i % 8)/1000, "customer_lng": 77.42,
                         "item_count": 1+i % 4, "restaurant_orders_hour": 1+i % 6,
                         "accepted_at": (t+timedelta(minutes=2)).isoformat(),
                         "ready_at": (t+timedelta(minutes=12+i % 8)).isoformat(),
                         "delivered_at": (t+timedelta(minutes=duration)).isoformat()})
        models = train(rows)
        for kind in ["eta", "prep"]:
            self.assertGreaterEqual(models[kind]["metrics"]["mae"], 0)
            self.assertGreater(models[kind]["metrics"]["test"], 0)
        self.assertIn("brier", models["delay"]["metrics"])
        self.assertIn("city", models["demand"])


if __name__ == "__main__":
    unittest.main()
