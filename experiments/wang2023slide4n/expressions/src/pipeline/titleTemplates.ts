// Library of template titles matched against code ([tool match] -> template_titles_1*).
export interface TitleRule { pattern: RegExp; title: string }

export const TITLE_RULES: TitleRule[] = [
  { pattern: /\b(read_csv|read_excel|read_json|read_parquet|read_sql|load_dataset|np\.load|open)\s*\(/, title: "Loading the Data" },
  { pattern: /\b(dropna|fillna|drop_duplicates|astype|replace|rename|isnull|isna)\s*\(/, title: "Cleaning the Data" },
  { pattern: /\b(merge|join|concat|groupby|pivot_table|agg|aggregate|melt)\s*\(/, title: "Aggregating and Combining Data" },
  { pattern: /\b(describe|info|value_counts|head|corr|nunique)\s*\(/, title: "Exploring the Data" },
  { pattern: /\b(train_test_split|KFold|StratifiedKFold)\b/, title: "Splitting Train and Test Sets" },
  { pattern: /\b(StandardScaler|MinMaxScaler|OneHotEncoder|LabelEncoder|get_dummies|PCA)\b/, title: "Feature Engineering" },
  { pattern: /\.fit\s*\(|\bcompile\s*\(/, title: "Training the Model" },
  { pattern: /\b(accuracy_score|f1_score|precision_score|recall_score|roc_auc_score|mean_squared_error|r2_score|classification_report|confusion_matrix|\.score)\s*\(/, title: "Evaluating the Model" },
  { pattern: /\.predict(_proba)?\s*\(/, title: "Making Predictions" },
  { pattern: /\b(GridSearchCV|RandomizedSearchCV|optuna)\b/, title: "Tuning Hyperparameters" },
  { pattern: /\b(plt\.|sns\.|px\.|\.plot\s*\(|alt\.Chart|hist\s*\()/, title: "Visualizing the Results" },
  { pattern: /\b(ttest_ind|chi2_contingency|pearsonr|spearmanr|ols|mannwhitneyu)\b/, title: "Statistical Testing" },
  { pattern: /\b(to_csv|to_excel|savefig|dump|save)\s*\(/, title: "Saving the Results" },
];
