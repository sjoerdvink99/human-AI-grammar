"""Builds samples/housing_analysis.ipynb: a small data-science notebook with stored outputs (plots via matplotlib)."""
import base64, io, json, random, sys
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

random.seed(3)
out_path = sys.argv[1]

def png(fig):
    buf = io.BytesIO(); fig.savefig(buf, format="png", dpi=90, bbox_inches="tight"); plt.close(fig)
    return base64.b64encode(buf.getvalue()).decode()

def md(i, src): return {"cell_type": "markdown", "id": f"c{i:02d}", "metadata": {}, "source": src}
def code(i, src, outputs, n): return {"cell_type": "code", "id": f"c{i:02d}", "metadata": {}, "execution_count": n, "source": src, "outputs": outputs}
def stream(t): return {"output_type": "stream", "name": "stdout", "text": t}
def html(h, plain="DataFrame"): return {"output_type": "execute_result", "execution_count": None, "metadata": {}, "data": {"text/html": h, "text/plain": plain}}
def img(b): return {"output_type": "display_data", "metadata": {}, "data": {"image/png": b, "text/plain": "<Figure>"}}

def table(cols, rows):
    head = "".join(f"<th>{c}</th>" for c in cols)
    body = "".join("<tr>" + "".join(f"<td>{v}</td>" for v in r) + "</tr>" for r in rows)
    return f'<table class="dataframe"><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table>'

prices = [random.gauss(320, 90) for _ in range(400)]
sqft = [p * 5.5 + random.gauss(0, 250) for p in prices]
fig, ax = plt.subplots(figsize=(5, 3.2)); ax.hist(prices, bins=30, color="#4c78a8"); ax.set_xlabel("Price ($1000s)"); ax.set_ylabel("Count"); ax.set_title("Distribution of sale prices")
hist = png(fig)
fig, ax = plt.subplots(figsize=(5, 3.2)); ax.scatter(sqft, prices, s=8, alpha=.6, color="#f58518"); ax.set_xlabel("Living area (sqft)"); ax.set_ylabel("Price ($1000s)"); ax.set_title("Price vs. living area")
scatter = png(fig)
hoods = ["Downtown", "Riverside", "Oakwood", "Hillcrest", "Lakeview"]; med = [412, 355, 298, 276, 341]
fig, ax = plt.subplots(figsize=(5, 3.2)); ax.bar(hoods, med, color="#54a24b"); ax.set_ylabel("Median price ($1000s)"); ax.set_title("Median price by neighborhood")
bars = png(fig)
feats = ["sqft", "neighborhood", "year_built", "bedrooms", "lot_size"]; imp = [0.46, 0.21, 0.14, 0.11, 0.08]
fig, ax = plt.subplots(figsize=(5, 3.2)); ax.barh(feats[::-1], imp[::-1], color="#b279a2"); ax.set_xlabel("Importance"); ax.set_title("Feature importance")
fi = png(fig)

cells = [
    md(1, "# Predicting House Prices\nWe analyse 1,460 home sales to understand what drives sale prices."),
    code(2, "import pandas as pd\nimport numpy as np\nimport matplotlib.pyplot as plt\nfrom sklearn.model_selection import train_test_split\nfrom sklearn.ensemble import RandomForestRegressor\nfrom sklearn.metrics import mean_absolute_error, r2_score", [], 1),
    md(3, "## Loading the data"),
    code(4, "houses = pd.read_csv('data/house_sales.csv')\nhouses.head()", [html(table(["sqft", "bedrooms", "year_built", "neighborhood", "lot_size", "price"], [[1710, 3, 2003, "Riverside", 8450, 208500], [1262, 3, 1976, "Oakwood", 9600, 181500], [1786, 3, 2001, "Riverside", 11250, 223500], [1717, 3, 1915, "Hillcrest", 9550, 140000], [2198, 4, 2000, "Downtown", 14260, 250000]]))], 2),
    code(5, "print(houses.shape)\nhouses.isna().sum().sort_values(ascending=False).head(3)", [stream("(1460, 6)\n"), {"output_type": "execute_result", "execution_count": 3, "metadata": {}, "data": {"text/plain": "lot_size      259\nyear_built      8\nbedrooms        0\ndtype: int64"}}], 3),
    md(6, "## Cleaning\nMissing lot sizes are filled with the neighborhood median; sale prices are converted to thousands."),
    code(7, "houses['lot_size'] = houses.groupby('neighborhood')['lot_size'].transform(lambda s: s.fillna(s.median()))\nhouses = houses.dropna(subset=['year_built'])\nhouses['price_k'] = houses['price'] / 1000\nprint(f'{len(houses)} rows after cleaning')", [stream("1452 rows after cleaning\n")], 4),
    md(8, "## Exploring prices"),
    code(9, "fig, ax = plt.subplots()\nax.hist(houses['price_k'], bins=30)\nax.set_xlabel('Price ($1000s)')\nax.set_title('Distribution of sale prices')\nplt.show()", [img(hist)], 5),
    code(10, "fig, ax = plt.subplots()\nax.scatter(houses['sqft'], houses['price_k'], s=8, alpha=.6)\nax.set_xlabel('Living area (sqft)')\nplt.show()\nprint('correlation:', round(houses['sqft'].corr(houses['price_k']), 2))", [img(scatter), stream("correlation: 0.71\n")], 6),
    code(11, "by_hood = houses.groupby('neighborhood')['price_k'].median().sort_values(ascending=False)\nby_hood.plot.bar(title='Median price by neighborhood')\nplt.show()", [img(bars)], 7),
    md(12, "## Modelling\nA random forest predicts the sale price from the house features."),
    code(13, "features = pd.get_dummies(houses[['sqft', 'bedrooms', 'year_built', 'lot_size', 'neighborhood']])\ntarget = houses['price_k']\nX_train, X_test, y_train, y_test = train_test_split(features, target, test_size=0.2, random_state=0)", [], 8),
    code(14, "model = RandomForestRegressor(n_estimators=300, random_state=0)\nmodel.fit(X_train, y_train)\npredictions = model.predict(X_test)\nprint('MAE:', round(mean_absolute_error(y_test, predictions), 1))\nprint('R2:', round(r2_score(y_test, predictions), 2))", [stream("MAE: 21.4\nR2: 0.84\n")], 9),
    code(15, "importances = pd.Series(model.feature_importances_, index=features.columns)\nimportances.groupby(lambda c: c.split('_')[0]).sum().sort_values().plot.barh(title='Feature importance')\nplt.show()", [img(fi)], 10),
]
nb = {"nbformat": 4, "nbformat_minor": 5, "metadata": {"kernelspec": {"name": "python3", "display_name": "Python 3", "language": "python"}, "language_info": {"name": "python"}}, "cells": cells}
json.dump(nb, open(out_path, "w"), indent=1)
print("wrote", out_path)
