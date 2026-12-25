import { Prisma } from "@prisma/client";
import { hash } from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getRequestId, logger } from "@/lib/logger";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

export async function POST(request: NextRequest) {
  const requestId = getRequestId(request.headers);
  try {
    const ip = getClientIp(request.headers);
    const rate = await checkRateLimit(`register:${ip}`, 10, 15 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { message: "Too many registration attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ message: "Invalid JSON payload." }, { status: 400 });
    }

    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!name || !email || !password) {
      return NextResponse.json({ message: "Please fill in every field." }, { status: 400 });
    }
    if (name.length > 60 || email.length > 191) {
      return NextResponse.json({ message: "One of the fields is too long." }, { status: 400 });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ message: "Enter a valid email address." }, { status: 400 });
    }
    const passwordBytes = Buffer.byteLength(password, "utf8");
    if (password.length < 8 || passwordBytes > 72) {
      return NextResponse.json({ message: "Password must be between 8 characters and 72 bytes." }, { status: 400 });
    }

    const existingUser = await db.user.findUnique({ where: { email }, select: { id: true } });
    if (existingUser) {
      return NextResponse.json({ message: "Unable to register with the provided details." }, { status: 409 });
    }

    const passwordHash = await hash(password, 12);
    const created = await db.user.create({
      data: { name, email, password: passwordHash },
      select: { id: true },
    });
    logger.info("auth.user_registered", { requestId, userId: created.id, operation: "register" });
    return NextResponse.json({ message: "Account created. You can now log in." }, { status: 201 });
  } catch (error) {
    logger.error("auth.register_failed", { requestId, operation: "register" }, error);
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") {
        return NextResponse.json({ message: "Unable to register with the provided details." }, { status: 409 });
      }
      if (error.code === "P2021" || error.code === "P2022") {
        return NextResponse.json(
          { message: "Database schema is out of date. Please run prisma migrate deploy." },
          { status: 503 }
        );
      }
      return NextResponse.json(
        { message: `Database error (${error.code}). Please check server logs.` },
        { status: 500 }
      );
    }
    if (error instanceof Prisma.PrismaClientInitializationError) {
      return NextResponse.json(
        { message: "Database is currently unreachable. Please check your database service." },
        { status: 503 }
      );
    }
    const errCode = (error as { code?: string })?.code;
    return NextResponse.json(
      { message: errCode ? `Could not create your account (${errCode}).` : "Could not create your account." },
      { status: 500 }
    );
  }
}
