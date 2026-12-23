import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, MemoryRouter, Route, Routes } from "react-router-dom";
import { DEMO } from "./api";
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
import NotFound from "./pages/NotFound";
import Login from "./pages/Login";
import Register from "./pages/Register";
import { ScrollToTop } from "./components/motion";

// The static demo cannot use real URL paths, so it routes in memory.
const Router = DEMO ? MemoryRouter : BrowserRouter;

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Router>
      <ScrollToTop />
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
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Router>
  </React.StrictMode>
);
