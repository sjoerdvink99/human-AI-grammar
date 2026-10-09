import type { KnowledgeEntry } from '../shared/types.ts';

/** financial_knowledge_1: built-in collection of financial concept descriptions. */
const RAW: [string, string][] = [
  ['Inflation', 'Inflation is the rate at which the general level of prices rises, usually measured year over year by the Consumer Price Index (CPI). Rising inflation erodes purchasing power.'],
  ['Consumer Price Index (CPI)', 'The CPI measures the average change in prices paid by consumers for a basket of goods and services. Core CPI excludes volatile food and energy prices.'],
  ['Interest rate', 'An interest rate is the cost of borrowing money, expressed as a percentage. Central banks set policy rates to steer inflation and employment.'],
  ['Federal funds rate', 'The federal funds rate is the target rate set by the US Federal Reserve for overnight lending between banks. Hikes tighten financial conditions; cuts loosen them.'],
  ['Central bank', 'A central bank (such as the Federal Reserve or ECB) manages monetary policy, money supply and interest rates to keep prices stable.'],
  ['Rate hike', 'A rate hike raises the policy interest rate, making borrowing more expensive; it is typically used to cool inflation.'],
  ['Rate cut', 'A rate cut lowers the policy interest rate to stimulate borrowing, spending and investment, typically during slowdowns.'],
  ['Stock index', 'A stock index such as the S&P 500 tracks the value of a group of stocks and is used as a barometer of the market.'],
  ['S&P 500', 'The S&P 500 is a market-capitalization-weighted index of 500 large US companies and is widely used as a benchmark for US equities.'],
  ['Bull market', 'A bull market is a sustained period of rising prices, commonly defined as a rise of 20% or more from a recent low.'],
  ['Bear market', 'A bear market is a decline of 20% or more from a recent peak, often accompanied by pessimism.'],
  ['Volatility', 'Volatility measures how much prices fluctuate. High volatility means large, rapid price swings and greater uncertainty.'],
  ['Recession', 'A recession is a significant decline in economic activity, often signalled by two consecutive quarters of falling GDP.'],
  ['GDP', 'Gross Domestic Product (GDP) is the total value of goods and services produced in an economy; its growth rate summarizes economic momentum.'],
  ['Unemployment rate', 'The unemployment rate is the share of the labour force without a job that is actively seeking work. It is a lagging indicator of economic health.'],
  ['Bond yield', 'A bond yield is the return an investor earns on a bond. Yields move inversely to bond prices.'],
  ['Yield curve', 'The yield curve plots yields across maturities. An inverted curve (short-term yields above long-term) has historically preceded recessions.'],
  ['Treasury', 'US Treasuries are government debt securities considered among the safest assets; the 10-year Treasury yield is a key benchmark rate.'],
  ['Exchange rate', 'An exchange rate is the price of one currency in terms of another. A stronger dollar makes imports cheaper and exports less competitive.'],
  ['Crude oil', 'Crude oil prices (e.g. Brent, WTI) reflect global supply and demand; they feed into transport and energy costs and thus inflation.'],
  ['Gold', 'Gold is often treated as a safe-haven asset and a hedge against inflation and currency weakness.'],
  ['Earnings', 'Corporate earnings are company profits. Earnings reports compared against analyst expectations often move stock prices.'],
  ['Price-to-earnings ratio', 'The P/E ratio divides a stock price by earnings per share; a high P/E suggests investors expect strong future growth.'],
  ['Market capitalization', 'Market capitalization is the total market value of a company’s shares: share price times shares outstanding.'],
  ['Dividend', 'A dividend is a distribution of profits to shareholders, usually paid in cash.'],
  ['Liquidity', 'Liquidity describes how easily an asset can be bought or sold without affecting its price, or how much cash is available in the system.'],
  ['Quantitative easing', 'Quantitative easing is a central bank buying assets to inject money into the economy and push down long-term rates.'],
  ['Housing market', 'The housing market reflects home prices, sales and construction; it is very sensitive to mortgage rates.'],
  ['Mortgage rate', 'Mortgage rates are interest rates on home loans; they tend to follow long-term government bond yields.'],
  ['Cryptocurrency', 'Cryptocurrencies such as Bitcoin are digital assets secured by cryptography, known for very high volatility.'],
  ['Supply chain', 'Supply chain disruptions delay or raise the cost of goods, and can push up inflation.'],
  ['Year over year', 'Year-over-year (YoY) change compares a value with the same period one year earlier, removing seasonal effects.'],
];

export const FINANCIAL_KNOWLEDGE: KnowledgeEntry[] = RAW.map(([term, text], i) => ({ id: `k${i + 1}`, term, text }));
