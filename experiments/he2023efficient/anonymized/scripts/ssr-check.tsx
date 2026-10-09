import React from "react"; (globalThis as any).React = React;
import { renderToString } from "react-dom/server";
import { App } from "../src/client/App.tsx";
const html = renderToString(<App />);
console.log(html.length, html.includes("Generate views"), html.includes("machine-sensors"));
