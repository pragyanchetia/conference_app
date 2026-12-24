"use client";

import { FormEvent, useState } from "react";
import { getSession, signIn, useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/use-toast";
import { broadcastAuthSync } from "@/lib/share-meeting";

export function sanitizeCallbackUrl(raw: string | null): string | null {
  if (!raw) return null;
  if (raw.startsWith("/") && !raw.startsWith("//")) return raw;
  return null;
}

const LoginForm = ({ showGoogle = false }: { showGoogle?: boolean }) => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { update } = useSession();
  const [isLoading, setIsLoading] = useState(false);

  const safeCallback = sanitizeCallbackUrl(searchParams.get("callbackUrl"));
  const authError = searchParams.get("error");

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") ?? "").trim().toLowerCase();
    const password = String(formData.get("password") ?? "");

    if (!email || !password) {
      toast({ description: "Please enter your email and password." });
      return;
    }

    setIsLoading(true);
    try {
      const result = await signIn("credentials", { email, password, redirect: false });
      if (result?.error) {
        toast({ description: "Email or password is incorrect." });
        return;
      }
      const updatedSession = await update();
      const nextSession = updatedSession ?? (await getSession());
      const userId = (nextSession?.user as { id?: string } | undefined)?.id;
      const destination = safeCallback || (userId ? `/user/${userId}` : "/");
      broadcastAuthSync("sign-in");
      toast({ description: "Login successful." });
      router.replace(destination);
      router.refresh();
    } catch {
      toast({ description: "Could not log in. Please try again." });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      {authError && (
        <p className="rounded-md border border-red-400/30 bg-red-950/40 px-3 py-2 text-xs text-red-200">
          Authentication failed. Please check your credentials or try another sign-in method.
        </p>
      )}
      <form onSubmit={handleSubmit} className="flex flex-col space-y-3">
        <Input
          type="email"
          placeholder="Email"
          name="email"
          autoComplete="email"
          required
          disabled={isLoading}
          className="border-white/10 bg-dark-3 text-white placeholder:text-slate-400"
        />
        <Input
          type="password"
          placeholder="Password"
          name="password"
          autoComplete="current-password"
          required
          disabled={isLoading}
          className="border-white/10 bg-dark-3 text-white placeholder:text-slate-400"
        />
        <Button type="submit" disabled={isLoading} className="bg-sky-400 text-slate-950 hover:bg-sky-500">
          {isLoading ? "Logging in..." : "Login"}
        </Button>
      </form>

      {showGoogle && (
        <div className="flex flex-col items-center gap-3 pt-1">
          <span className="text-xs uppercase text-slate-400">Or</span>
          <Button
            type="button"
            variant="outline"
            disabled={isLoading}
            className="w-full border-white/15 bg-dark-3 text-white hover:bg-dark-4 hover:text-white"
            onClick={() => signIn("google", { callbackUrl: safeCallback || "/" })}
          >
            Continue with Google
          </Button>
        </div>
      )}
    </div>
  );
};

export default LoginForm;
