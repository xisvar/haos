import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "./styles.css";
import Home from "./pages/Home";
import AdminShell from "./pages/admin/AdminShell";
import Overview from "./pages/admin/Overview";
import Simulator from "./pages/admin/Simulator";
import Allocation from "./pages/admin/Allocation";
import Occupancy from "./pages/admin/Occupancy";
import Integrity from "./pages/admin/Integrity";
import Student from "./pages/Student";
import HallDesk from "./pages/HallDesk";
import Transparency from "./pages/Transparency";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/admin" element={<AdminShell />}>
          <Route index element={<Overview />} />
          <Route path="simulator" element={<Simulator />} />
          <Route path="allocation" element={<Allocation />} />
          <Route path="occupancy" element={<Occupancy />} />
          <Route path="integrity" element={<Integrity />} />
        </Route>
        <Route path="/student" element={<Student />} />
        <Route path="/hall" element={<HallDesk />} />
        <Route path="/public" element={<Transparency />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>
);
