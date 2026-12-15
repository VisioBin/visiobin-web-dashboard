"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "../hooks/useAuth";
import { DashboardProvider } from "../context/DashboardContext";
import Sidebar from "../components/shared/Sidebar";
import BottomNav from "../components/shared/BottomNav";
import Header from "../components/shared/Header";
import { useRouter, usePathname } from "next/navigation";
import ErrorBoundary from "../components/shared/ErrorBoundary";
import CommandPalette from "../components/shared/CommandPalette";

export default function DashboardLayout({ children }) {
  const { mounted, isAuthenticated, isCheckingAuth, logout, user } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [theme, setTheme] = useState(() =>
    typeof window === "undefined" ? "dark" : localStorage.getItem("visiobin-theme") || "dark"
  );
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    document.body.classList.toggle("light-mode", theme === "light");
  }, [theme]);

  const toggleTheme = () => {
    const newTheme = theme === "dark" ? "light" : "dark";
    setTheme(newTheme);
    localStorage.setItem("visiobin-theme", newTheme);
    document.body.classList.toggle("light-mode", newTheme === "light");
  };

  // Auth Protection
  useEffect(() => {
    if (mounted && !isCheckingAuth && !isAuthenticated) {
      router.push("/");
    }
  }, [mounted, isCheckingAuth, isAuthenticated, router]);

  // Close mobile sidebar on path change (adjust state during render —
  // the React-documented alternative to a synchronous setState effect)
  const [prevPathname, setPrevPathname] = useState(pathname);
  if (pathname !== prevPathname) {
    setPrevPathname(pathname);
    setSidebarOpen(false);
  }

  if (!mounted || isCheckingAuth) return null;
  if (!isAuthenticated) return null;

  return (
    <DashboardProvider>
      <div className="app-container">
        {sidebarOpen && (
          <div
            className="sidebar-overlay"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        <Sidebar 
          sidebarOpen={sidebarOpen} 
          setSidebarOpen={setSidebarOpen} 
          theme={theme} 
          toggleTheme={toggleTheme}
          user={user}
          logout={logout}
        />

        <main className={`main-content ${pathname === '/map' ? 'no-scroll' : ''}`}>
           <Header setSidebarOpen={setSidebarOpen} />
           <div
             style={{ width: "100%", minHeight: pathname === '/map' ? '100%' : 1, height: pathname === '/map' ? '100%' : 'auto', display: "flex", flexDirection: "column" }}
           >
             <ErrorBoundary>
               {children}
             </ErrorBoundary>
           </div>
         </main>

         <BottomNav />
         <CommandPalette />
      </div>
    </DashboardProvider>
  );
}
