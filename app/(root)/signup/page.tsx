import { Suspense } from "react";
import SignUpForm from "@/components/forms/sign-up-form";

const Page = () => {
  return (
    <Suspense fallback={<div className="flex min-h-[calc(100vh-5rem)] items-center justify-center text-white">Loading...</div>}>
      <SignUpForm showGoogle={Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)} />
    </Suspense>
  );
};

export default Page;
