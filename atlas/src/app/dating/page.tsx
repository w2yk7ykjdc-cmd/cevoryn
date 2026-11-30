import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getUser } from "@/lib/auth";
import { ROUTES } from "@/lib/constants";

import { DatingApp } from "./dating-app";

export const metadata: Metadata = {
  title: "Dating — CEVORYN",
  description: "Meet people, build genuine connections, and chat safely.",
};

export default async function DatingPage() {
  const user = await getUser();
  if (!user) redirect(ROUTES.LOGIN);
  return <DatingApp />;
}
