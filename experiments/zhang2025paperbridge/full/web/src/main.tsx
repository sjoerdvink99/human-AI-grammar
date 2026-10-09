import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { StateProvider } from "./state.tsx";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StateProvider>
    <App />
  </StateProvider>,
);
