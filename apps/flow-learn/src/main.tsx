import React from "react";
import { createRoot } from "react-dom/client";
import FlowLearnApp from "./FlowLearnApp";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode><FlowLearnApp /></React.StrictMode>
);
