import Link from "next/link";
import { Lockup } from "@/components/Brand";
export default function Missing() {
  return (
    <main className="brandStatus">
      <Lockup />
      <h1>404</h1>
      <p>Page not found / पेज नहीं मिला</p>
      <Link href="/" className="btn black">
        Home / होम
      </Link>
    </main>
  );
}
