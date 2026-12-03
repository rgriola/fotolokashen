import Link from "next/link";

export default function UnavailableShareLink() {
  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-6 text-center">
      <h1 className="text-2xl font-semibold">Share link unavailable</h1>
      <p className="mt-3 text-muted-foreground">
        This share link has expired or was revoked. Ask the owner to create a
        new link.
      </p>
      <Link href="/" className="mt-6 text-primary underline">
        Go to fotolokashen
      </Link>
    </main>
  );
}
