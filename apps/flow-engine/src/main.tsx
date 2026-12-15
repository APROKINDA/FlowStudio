import React from "react";
import { createRoot } from "react-dom/client";
import FlowEngineApp from "./FlowEngineApp";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode><FlowEngineApp /></React.StrictMode>
);
