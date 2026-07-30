import React from "react";
import { createRoot } from "react-dom/client";
import { MotionDNAApp } from "../app/motion-dna-app";

const root = document.getElementById("motiondna-root");

if (!root) {
  throw new Error("MotionDNA root element is missing");
}

createRoot(root).render(
  <React.StrictMode>
    <MotionDNAApp />
  </React.StrictMode>,
);
