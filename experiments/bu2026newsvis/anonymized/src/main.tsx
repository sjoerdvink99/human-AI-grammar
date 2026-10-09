import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ProjectProvider } from "./store";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <ProjectProvider>
    <App />
  </ProjectProvider>,
);
