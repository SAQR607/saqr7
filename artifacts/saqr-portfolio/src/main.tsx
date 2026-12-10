// Must run before App: captures and strips Telegram launch data from the URL.
import "./pages/admin/launchData";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(<App />);
