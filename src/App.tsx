import { useEffect, useState } from "react";
import { HashRouter, Route, Routes, useNavigate } from "react-router-dom";
import "@twa-dev/sdk";
import "./App.css";
import { ThemeProvider } from "./contexts/ThemeContext";

// Components
import Home from "./components/home";
import Send from "./components/Send";
import ClaimInvite from "./components/claim-invite";
import Tools from "./components/tools";
import Register from "./components/AccountRegistration";
import Swap from "./components/swap";
import Welcome from "./components/Frontier";
import Market from "./components/finance";
import Tokenomics from "./components/tokenomics";
import Tontools from "./components/tontools";
import Buy from "./components/Buy";
import Settings from "./components/settings";
import Security from "./components/security";
import Agenda from "./components/Agenda";
import Contact from "./components/contact";
import Organizer from "./components/organizer";
import Usdt from "./components/USDT";
import UserLogin from "./components/loginPage";
import PIN from "./components/PIN";
import Stake from "./components/stake";
import RWA from "./components/RWA";
import Latest from "./components/latest";
import Scan from "./components/scan";
import AgroApp from "./components/agro";
import Marketplace from "./components/marketplace";
import CheckoutContainer from "./components/checkout";
import RemindMarket from "./components/Reminder";
import UnderConstruction from "./components/UnderConstruction";

// NextPlate FoodTech Modules
import FoodWallet from "./components/food-wallet";
import VendorPortal from "./components/vendor";
import VendorLogin from "./components/vendor-login";
import VendorRegister from "./components/vendor-register";
import AIFoodAssistant from "./components/ai-assistant";
import InstitutionalDashboard from "./components/institutional";
import TrustLayerComponent from "./components/trust";
import MallWorld from "./components/mall/MallWorld";

function AppWrapper() {
  return (
    <HashRouter>
      <App />
    </HashRouter>
  );
}

function App() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
 useEffect(() => {
    const timer = setTimeout(() => {
      setLoading(false);
    }, 2000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
  if (!loading) {
    const path = window.location.hash.replace("#", "") || "/";
    if (path === "/welcome" || path === "/") {
      navigate("/user");
    }
  }
}, [loading]);

  return (
    <ThemeProvider>
    <div
      style={{
        left: "0%",
        right: "0%",
        top: "0%",
        bottom: "0%",
        position: "fixed",
        overflow: "auto",
      }}
    >
      <Routes>
      
        <Route path="/user" element={<UserLogin />} />
        <Route path="/home" element={<Home />} />
        <Route path="/checkout" element={<CheckoutContainer />} />
         <Route path="/send" element={<Send />} />
        <Route path="/claim" element={<ClaimInvite />} />
         <Route path="/swap" element={<Swap />} /> 
        <Route path="/register" element={<Register />} />
        <Route path="/tools" element={<Tools />} />
        <Route path="/market" element={<Market />} />
        <Route path="/discover" element={<UnderConstruction />} />
        <Route path="/marketplace" element={<Marketplace />} />
        <Route path="/tokenomics" element={<Tokenomics />} />
        <Route path="/tontools" element={<Tontools />} />
        <Route path="/buy" element={<Buy />} />
        <Route path="/latest" element={<Latest />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/agenda" element={<Agenda />} />
        <Route path="/security" element={<Security />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/organizer" element={<Organizer />} />
        <Route path="/stake" element={<Stake />} />
         <Route path="/rwa" element={<RWA />} />
        <Route path="/pin" element={<PIN />} />
         <Route path="/usdt" element={<Usdt />} /> 
        <Route path="/scan" element={<Scan />} />
        <Route path="/Agro" element={<AgroApp />} />
        <Route path="/reminders" element={<RemindMarket/>}/>
          <Route path="/welcome" element={<Welcome />} />
          
          {/* NextPlate FoodTech Routes */}
          <Route path="/wallet" element={<FoodWallet />} />
          <Route path="/vendor-login" element={<VendorLogin />} />
          <Route path="/vendor-register" element={<VendorRegister />} />
          <Route path="/vendor" element={<VendorPortal />} />
          <Route path="/ai-assistant" element={<AIFoodAssistant />} />
          <Route path="/institutional" element={<InstitutionalDashboard />} />
          <Route path="/trust" element={<TrustLayerComponent />} />
          <Route path="/malls" element={<MallWorld />} />
         
      </Routes>
    </div>
    </ThemeProvider>
  );
}

export default AppWrapper;
