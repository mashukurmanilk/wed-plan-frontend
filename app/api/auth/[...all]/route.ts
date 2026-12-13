import { auth } from "@/app/lib/auth";
import { connectAuthDatabase } from "@/app/lib/mongodb";
import { toNextJsHandler } from "better-auth/next-js";

const handlers = toNextJsHandler(auth);

async function handleAuth(request: Request) {
  try {
    await connectAuthDatabase();
  } catch (error) {
    console.error("Authentication database connection failed:", error);
    return Response.json(
      { code: "DATABASE_UNAVAILABLE", message: "Sign in is temporarily unavailable. Please try again shortly." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  return request.method === "POST" ? handlers.POST(request) : handlers.GET(request);
}

export { handleAuth as POST, handleAuth as GET };
