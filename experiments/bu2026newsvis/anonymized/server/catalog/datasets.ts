// Built-in sample dataset catalog searched by tool_2. Values are rounded approximations of public
// statistics, included for demonstration only.
import type { Table } from "../../shared/types.js";

export type CatalogEntry = Table & { description: string; tags: string[] };

const t = (name: string, source: string, description: string, tags: string[], columns: string[], data: (string | number)[][]): CatalogEntry => ({
  name,
  source,
  description,
  tags,
  columns,
  rows: data.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i]]))),
});

export const CATALOG: CatalogEntry[] = [
  t("World population", "UN World Population Prospects (approx.)", "Total world population in billions by year", ["population", "people", "demography", "growth", "world"],
    ["year", "population_billions"],
    [[1950, 2.54], [1960, 3.03], [1970, 3.7], [1980, 4.44], [1990, 5.33], [2000, 6.15], [2010, 6.99], [2020, 7.84]]),
  t("Global CO2 emissions", "Global Carbon Project (approx.)", "Fossil CO2 emissions in gigatonnes per year", ["co2", "carbon", "emissions", "climate", "fossil", "pollution", "greenhouse"],
    ["year", "emissions_gt"],
    [[1960, 9.4], [1970, 14.9], [1980, 19.4], [1990, 22.7], [2000, 25.5], [2010, 33.4], [2020, 35.0]]),
  t("Solar PV capacity", "IRENA (approx.)", "Cumulative installed solar photovoltaic capacity worldwide in gigawatts", ["solar", "renewable", "energy", "capacity", "photovoltaic", "clean", "power"],
    ["year", "capacity_gw"],
    [[2010, 40], [2012, 100], [2014, 177], [2016, 296], [2018, 486], [2020, 714], [2022, 1053]]),
  t("Life expectancy by region", "UN (approx., 2019)", "Life expectancy at birth in years by world region", ["life", "expectancy", "health", "region", "longevity", "age"],
    ["region", "life_expectancy"],
    [["Africa", 63], ["Asia", 74], ["Europe", 79], ["Latin America", 75], ["North America", 79], ["Oceania", 79]]),
  t("Global temperature anomaly", "NASA GISTEMP (approx.)", "Global mean surface temperature anomaly in °C relative to 1951-1980", ["temperature", "warming", "climate", "heat", "anomaly", "global"],
    ["year", "anomaly_c"],
    [[1960, -0.03], [1970, 0.03], [1980, 0.26], [1990, 0.45], [2000, 0.39], [2010, 0.72], [2016, 1.01], [2020, 1.01], [2023, 1.17]]),
  t("Internet users", "ITU (approx.)", "Share of the world population using the internet, percent", ["internet", "online", "digital", "users", "connectivity", "technology"],
    ["year", "share_percent"],
    [[2000, 7], [2005, 16], [2010, 29], [2015, 40], [2020, 59], [2023, 67]]),
  t("Electric car sales", "IEA Global EV Outlook (approx.)", "Global electric car sales in millions per year", ["electric", "car", "vehicle", "ev", "sales", "transport", "battery"],
    ["year", "sales_millions"],
    [[2015, 0.55], [2016, 0.75], [2017, 1.2], [2018, 2.0], [2019, 2.1], [2020, 3.0], [2021, 6.6], [2022, 10.2], [2023, 13.8]]),
];
