// Generates public/sample.ipynb: a small data-analysis notebook with text, table and figure outputs.
import fs from "node:fs";
const lines = (s) => s.split(/(?<=\n)/);
const bar = (labels, vals, title) => {
  const max = Math.max(...vals), W = 420, H = 260, bw = (W - 60) / vals.length;
  const bars = vals.map((v, i) => {
    const h = (v / max) * (H - 70);
    return `<rect x="${40 + i * bw + 6}" y="${H - 30 - h}" width="${bw - 12}" height="${h}" fill="#4c72b0"/>` +
      `<text x="${40 + i * bw + bw / 2}" y="${H - 12}" font-size="12" text-anchor="middle">${labels[i]}</text>` +
      `<text x="${40 + i * bw + bw / 2}" y="${H - 36 - h}" font-size="11" text-anchor="middle">${v}</text>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="100%" height="100%" fill="white"/><text x="${W / 2}" y="20" font-size="14" text-anchor="middle" font-family="sans-serif">${title}</text><line x1="40" y1="${H - 30}" x2="${W - 20}" y2="${H - 30}" stroke="#333"/>${bars}</svg>`;
};
let n = 0;
const md = (src) => ({ cell_type: "markdown", id: `c${++n}`, metadata: {}, source: lines(src) });
const code = (src, outputs = []) => ({ cell_type: "code", id: `c${++n}`, metadata: {}, execution_count: n, source: lines(src), outputs });
const text = (t) => ({ output_type: "stream", name: "stdout", text: lines(t) });
const html = (h, plain) => ({ output_type: "execute_result", execution_count: n, metadata: {}, data: { "text/html": lines(h), "text/plain": lines(plain) } });
const svg = (s) => ({ output_type: "display_data", metadata: {}, data: { "image/svg+xml": lines(s), "text/plain": ["<Figure size 640x480 with 1 Axes>"] } });

const cells = [
  md("# Predicting Customer Churn\nWe analyse a telecom customer dataset to understand who churns and train a model to predict it."),
  code("import pandas as pd\nimport numpy as np\nimport matplotlib.pyplot as plt\nfrom sklearn.model_selection import train_test_split\nfrom sklearn.ensemble import RandomForestClassifier\nfrom sklearn.metrics import accuracy_score, classification_report"),
  md("## Loading the data"),
  code("df = pd.read_csv('telco_churn.csv')\ndf.head()", [html(
    "<table><thead><tr><th></th><th>tenure</th><th>monthly_charges</th><th>contract</th><th>churn</th></tr></thead><tbody>" +
    "<tr><th>0</th><td>1</td><td>29.85</td><td>Month-to-month</td><td>No</td></tr>" +
    "<tr><th>1</th><td>34</td><td>56.95</td><td>One year</td><td>No</td></tr>" +
    "<tr><th>2</th><td>2</td><td>53.85</td><td>Month-to-month</td><td>Yes</td></tr>" +
    "<tr><th>3</th><td>45</td><td>42.30</td><td>One year</td><td>No</td></tr>" +
    "<tr><th>4</th><td>2</td><td>70.70</td><td>Month-to-month</td><td>Yes</td></tr></tbody></table>",
    "   tenure  monthly_charges        contract churn\n...")]),
  code("print(df.shape)\nprint(df['churn'].value_counts(normalize=True))", [text("(7043, 4)\nNo     0.735\nYes    0.265\nName: churn, dtype: float64\n")]),
  md("## Cleaning\nWe drop rows with missing charges and encode the target."),
  code("df = df.dropna(subset=['monthly_charges'])\ndf['churn'] = (df['churn'] == 'Yes').astype(int)\ndf = pd.get_dummies(df, columns=['contract'])", []),
  md("## Churn by contract type"),
  code("rates = df.groupby('contract_Month-to-month')['churn'].mean()\nplt.bar(['Long-term', 'Monthly'], rates.values)\nplt.title('Churn rate by contract')\nplt.show()",
    [svg(bar(["Long-term", "Monthly"], [0.07, 0.43], "Churn rate by contract"))]),
  md("## Modelling"),
  code("X = df.drop(columns=['churn'])\ny = df['churn']\nX_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)", []),
  code("model = RandomForestClassifier(n_estimators=200, max_depth=8, random_state=42)\nmodel.fit(X_train, y_train)", [text("RandomForestClassifier(max_depth=8, n_estimators=200, random_state=42)\n")]),
  code("y_pred = model.predict(X_test)\nprint('Accuracy:', round(accuracy_score(y_test, y_pred), 3))\nprint(classification_report(y_test, y_pred))",
    [text("Accuracy: 0.794\n              precision    recall  f1-score   support\n\n           0       0.83      0.91      0.87      1035\n           1       0.65      0.48      0.55       374\n\n    accuracy                           0.79      1409\n")]),
  code("importances = pd.Series(model.feature_importances_, index=X.columns).sort_values()\nimportances.plot(kind='barh')\nplt.title('Feature importance')",
    [svg(bar(["tenure", "charges", "monthly", "1yr", "2yr"], [0.38, 0.31, 0.19, 0.07, 0.05], "Feature importance"))]),
  md("## Conclusion\nShort tenure and month-to-month contracts are the strongest churn signals."),
];
const nb = { nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, cells };
fs.writeFileSync(new URL("../public/sample.ipynb", import.meta.url), JSON.stringify(nb, null, 1));
console.log("wrote public/sample.ipynb");
