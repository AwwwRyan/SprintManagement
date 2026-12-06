"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/components/providers/auth-provider";
import { DataProvider } from "@/components/providers/data-provider";
import { FullPageSpinner } from "@/components/common/full-page-spinner";
import { AppShell } from "@/components/layout/app-shell";

/** Protected route group: unauthenticated users are redirected to /login. */
export default function ProtectedLayout({ children }: { children: React.ReactNode }) {
  const { loading, actor } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    // signed-out visitors to the home page see the landing page; deep links go to sign-in and come back
    if (!loading && !actor) router.replace(!pathname || pathname === "/" ? "/welcome" : `/login?next=${encodeURIComponent(pathname)}`);
  }, [loading, actor, router, pathname]);

  if (loading || !actor) return <FullPageSpinner />;

  return (
    <DataProvider>
      <AppShell>{children}</AppShell>
    </DataProvider>
  );
}
