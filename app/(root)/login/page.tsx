import { Suspense } from "react";
import Link from "next/link";
import LoginForm from "@/components/forms/login-form";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const Page = () => {
  const showGoogle = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

  return (
    <div className="flex min-h-[calc(100vh-5rem)] items-center justify-center px-4 py-10 text-white">
      <Card className="w-full max-w-md border-white/10 bg-dark-2 text-white shadow-xl">
        <CardHeader>
          <CardTitle>Login</CardTitle>
          <CardDescription className="text-slate-400">Enter your credentials to access your rooms</CardDescription>
        </CardHeader>
        <CardContent>
          <Suspense fallback={<div className="h-40 animate-pulse rounded-md bg-dark-3" />}>
            <LoginForm showGoogle={showGoogle} />
          </Suspense>
        </CardContent>
        <CardFooter className="flex justify-center">
          <Link href="/signup" className="text-sm text-slate-300 hover:text-white">
            Don&apos;t have an account? Sign up
          </Link>
        </CardFooter>
      </Card>
    </div>
  );
};

export default Page;
