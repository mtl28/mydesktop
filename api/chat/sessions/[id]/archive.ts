import { handleHostedRequest } from "../../../../src/server/runtime.js";

export async function GET(request: Request) {
  return handleHostedRequest(request);
}

export async function POST(request: Request) {
  return handleHostedRequest(request);
}

export async function PUT(request: Request) {
  return handleHostedRequest(request);
}

export async function PATCH(request: Request) {
  return handleHostedRequest(request);
}

export async function DELETE(request: Request) {
  return handleHostedRequest(request);
}

export async function OPTIONS(request: Request) {
  return handleHostedRequest(request);
}

export async function HEAD(request: Request) {
  return handleHostedRequest(request);
}
