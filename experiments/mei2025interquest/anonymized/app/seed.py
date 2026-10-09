"""Generate the bundled sample database (a small retail shop with realistic quirks)."""
from __future__ import annotations

import os
import random
import sqlite3
from datetime import date, timedelta


def build(path: str) -> None:
    if os.path.exists(path):
        os.remove(path)
    rnd = random.Random(7)
    con = sqlite3.connect(path)
    con.executescript("""
    CREATE TABLE regions (code TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT, region_code TEXT REFERENCES regions(code),
        segment TEXT, signup_date TEXT, is_test INTEGER DEFAULT 0);
    CREATE TABLE products (sku TEXT PRIMARY KEY, title TEXT, category TEXT, list_price_cents INTEGER, discontinued INTEGER);
    CREATE TABLE orders (id INTEGER PRIMARY KEY, customer_id INTEGER REFERENCES customers(id), placed_at TEXT,
        status TEXT, channel TEXT);
    CREATE TABLE order_items (order_id INTEGER REFERENCES orders(id), sku TEXT REFERENCES products(sku),
        qty INTEGER, unit_price_cents INTEGER, discount_pct REAL);
    """)
    regions = [("NE", "North-East"), ("SE", "South-East"), ("MW", "Midwest"), ("W", "West")]
    con.executemany("INSERT INTO regions VALUES (?,?)", regions)
    first = ["Ana", "Ben", "Chen", "Dara", "Eli", "Fay", "Gus", "Hana", "Ivo", "Jun", "Kai", "Lea", "Mo", "Noa"]
    last = ["Smith", "Garcia", "Lee", "Patel", "Kim", "Novak", "Okafor", "Silva", "Berg", "Rossi"]
    start = date(2023, 1, 1)
    customers = []
    for i in range(1, 241):
        test = 1 if i % 40 == 0 else 0
        name = "TEST ACCOUNT" if test else f"{rnd.choice(first)} {rnd.choice(last)}"
        customers.append((i, name, rnd.choice(regions)[0], rnd.choice(["consumer", "consumer", "smb", "enterprise"]),
                          (start + timedelta(days=rnd.randint(0, 600))).isoformat(), test))
    con.executemany("INSERT INTO customers VALUES (?,?,?,?,?,?)", customers)
    cats = {"coffee": ["Espresso Beans", "House Blend", "Decaf Roast", "Cold Brew Pack"],
            "equipment": ["Grinder", "Pour-over Kit", "Kettle", "Espresso Machine"],
            "tea": ["Green Tea", "Earl Grey", "Chai Mix"]}
    products, n = [], 0
    for cat, titles in cats.items():
        for t in titles:
            n += 1
            base = {"coffee": 1400, "equipment": 6500, "tea": 900}[cat]
            products.append((f"SKU-{n:03d}", t, cat, base + rnd.randint(-300, 9000 if cat == "equipment" else 600),
                             1 if t in ("Decaf Roast", "Chai Mix") else 0))
    con.executemany("INSERT INTO products VALUES (?,?,?,?,?)", products)
    oid = 0
    for _ in range(1800):
        oid += 1
        cust = rnd.choice(customers)
        day = start + timedelta(days=rnd.randint(0, 700))
        status = rnd.choices(["D", "S", "P", "C", "R"], [70, 8, 5, 10, 7])[0]
        con.execute("INSERT INTO orders VALUES (?,?,?,?,?)",
                    (oid, cust[0], f"{day.isoformat()} {rnd.randint(7, 22):02d}:{rnd.randint(0, 59):02d}:00",
                     status, rnd.choice(["web", "web", "app", "store"])))
        for p in rnd.sample(products, rnd.randint(1, 3)):
            disc = rnd.choice([0, 0, 0, 0.1, 0.15, 0.25])
            con.execute("INSERT INTO order_items VALUES (?,?,?,?,?)",
                        (oid, p[0], rnd.randint(1, 4), p[3], disc))
    con.commit()
    con.close()


if __name__ == "__main__":
    build(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "sample.db"))
