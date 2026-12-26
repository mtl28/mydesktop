import { handleHostedRequest } from "../src/server/runtime";

async function route(request: Request) {
  return handleHostedRequest(request);
}

export const GET = route;
export const POST = route;
export const PUT = route;
export const PATCH = route;
export const DELETE = route;
export const OPTIONS = route;
export const HEAD = route;
