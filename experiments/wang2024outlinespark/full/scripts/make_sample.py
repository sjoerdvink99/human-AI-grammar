"""Build public/sample.ipynb: a small, executed data-analysis notebook with real chart and table outputs."""
import base64, io, json, sys, contextlib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

CELLS = [
    ("markdown", "# City Bike-Share Demand Analysis\nWe analyse one year of (synthetic) daily rentals to understand what drives demand and to build a simple forecasting model."),
    ("code", "import numpy as np\nimport pandas as pd\nimport matplotlib.pyplot as plt\nrng = np.random.default_rng(42)"),
    ("markdown", "## Loading the data"),
    ("code", "days = pd.date_range('2025-01-01', periods=365, freq='D')\ntemp = 12 + 10*np.sin((np.asarray(days.dayofyear)-110)/365*2*np.pi) + rng.normal(0, 2, 365)\nrain = rng.gamma(0.6, 3, 365).round(1)\nweekend = np.asarray(days.dayofweek >= 5)\nrentals = (800 + 55*temp - 40*rain - 150*weekend + rng.normal(0, 90, 365)).clip(50).round()\ndf = pd.DataFrame({'date': days, 'temp_c': temp.round(1), 'rain_mm': rain, 'weekend': weekend, 'rentals': rentals.astype(int)})\ndf.head()"),
    ("code", "df.describe()[['temp_c', 'rain_mm', 'rentals']].round(1)"),
    ("markdown", "## Exploratory analysis\nHow do rentals vary over the year?"),
    ("code", "monthly = df.set_index('date')['rentals'].resample('ME').mean()\nfig, ax = plt.subplots(figsize=(6, 3))\nmonthly.plot(ax=ax, marker='o', color='#2a6f97')\nax.set_title('Average daily rentals per month')\nax.set_ylabel('rentals')\nplt.tight_layout(); plt.show()"),
    ("code", "fig, ax = plt.subplots(figsize=(5, 3))\nax.scatter(df.temp_c, df.rentals, s=8, alpha=.6, color='#e07a5f')\nax.set_xlabel('temperature (°C)'); ax.set_ylabel('rentals')\nax.set_title('Rentals vs temperature')\nplt.tight_layout(); plt.show()"),
    ("code", "print('Correlation with rentals:')\nprint(df[['temp_c', 'rain_mm', 'weekend', 'rentals']].corr()['rentals'].round(2))"),
    ("code", "df.groupby('weekend')['rentals'].mean().round(0).rename(index={False: 'weekday', True: 'weekend'}).to_frame()"),
    ("markdown", "## Modeling\nWe fit a linear regression on temperature, rain and weekend, holding out the last two months."),
    ("code", "from numpy.linalg import lstsq\nX = np.column_stack([np.ones(365), df.temp_c, df.rain_mm, df.weekend.astype(int)])\ntrain, test = slice(0, 305), slice(305, 365)\ncoef, *_ = lstsq(X[train], df.rentals.values[train], rcond=None)\npred = X @ coef\nmae = np.abs(pred[test] - df.rentals.values[test]).mean()\nprint('coefficients (intercept, temp, rain, weekend):', coef.round(1))\nprint(f'Test MAE: {mae:.1f} rentals/day')"),
    ("code", "fig, ax = plt.subplots(figsize=(6, 3))\nax.plot(df.date[test], df.rentals[test], label='actual', color='#333')\nax.plot(df.date[test], pred[test], label='predicted', color='#2a9d8f')\nax.legend(); ax.set_title('Forecast on held-out period')\nplt.tight_layout(); plt.show()"),
    ("markdown", "## Conclusions\n- Temperature is the strongest driver of demand.\n- Rain and weekends reduce rentals.\n- A simple linear model forecasts within ~80 rentals/day.\n\nNext steps: add holidays and hourly data."),
]

def run():
    ns = {}
    nb_cells = []
    count = 0
    for kind, src in CELLS:
        if kind == "markdown":
            nb_cells.append({"cell_type": "markdown", "metadata": {}, "source": src.splitlines(True)})
            continue
        count += 1
        outputs = []
        images = []
        def show(*a, **k):
            buf = io.BytesIO(); plt.savefig(buf, format="png", dpi=90); plt.close("all")
            images.append(base64.b64encode(buf.getvalue()).decode())
        plt.show = show
        lines = src.rstrip().split("\n")
        last = lines[-1]
        stdout = io.StringIO()
        with contextlib.redirect_stdout(stdout):
            is_expr = not last.startswith((" ", "print", "plt.", "fig", "from", "import")) and "=" not in last.split("(")[0]
            if is_expr:
                exec("\n".join(lines[:-1]), ns)
                value = eval(last, ns)
            else:
                exec(src, ns); value = None
        if stdout.getvalue():
            outputs.append({"output_type": "stream", "name": "stdout", "text": stdout.getvalue().splitlines(True)})
        for img in images:
            outputs.append({"output_type": "display_data", "metadata": {}, "data": {"image/png": img, "text/plain": ["<Figure>"]}})
        if value is not None:
            data = {"text/plain": str(value).splitlines(True)}
            if hasattr(value, "to_html"):
                data["text/html"] = value.to_html(classes="dataframe").splitlines(True)
            outputs.append({"output_type": "execute_result", "execution_count": count, "metadata": {}, "data": data})
        nb_cells.append({"cell_type": "code", "execution_count": count, "metadata": {}, "outputs": outputs, "source": src.splitlines(True)})
    nb = {"cells": nb_cells, "metadata": {"kernelspec": {"name": "python3", "display_name": "Python 3", "language": "python"}}, "nbformat": 4, "nbformat_minor": 5}
    json.dump(nb, open(sys.argv[1], "w"), indent=1)

run()
