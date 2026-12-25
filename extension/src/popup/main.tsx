import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../../../frontend/src/index.css";
import "./popup.css";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
