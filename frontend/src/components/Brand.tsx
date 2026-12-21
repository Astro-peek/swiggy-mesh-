import Image from "next/image";
import Link from "next/link";
export function Lockup() {
  return (
    <span className="brand">
      <Image
        priority
        unoptimized
        src="/brand/swiggy-logo.png"
        width={124}
        height={40}
        alt="Swiggy"
      />{" "}
      Mess+
    </span>
  );
}
export function Brand() {
  return (
    <Link className="brandLink" href="/">
      <Lockup />
    </Link>
  );
}
export function BrandLoader({ label }: { label: string }) {
  return (
    <div className="brandStatus" role="status">
      <Lockup />
      <p>{label}</p>
      <div className="shimmer" />
    </div>
  );
}
export const foodTypes = [
  "biryani",
  "dosa",
  "paneer",
  "thali",
  "rajma",
  "idli",
  "samosa",
  "chai",
];
export function foodFor(label: string) {
  return (
    foodTypes.find((x) => label.toLowerCase().includes(x)) ||
    (/rice|chawal/i.test(label) ? "rajma" : undefined)
  );
}
export function Food({
  name,
  priority = false,
  small = false,
}: {
  name: string;
  priority?: boolean;
  small?: boolean;
}) {
  return (
    <Image
      className="food"
      priority={priority}
      unoptimized={small || name !== "feast"}
      sizes={
        name === "feast"
          ? "(max-width: 740px) 52vw, (max-width: 1280px) 46vw, 590px"
          : undefined
      }
      width={name === "feast" ? 920 : 360}
      height={name === "feast" ? 920 : 360}
      src={"/images/" + (small ? "small/" : "") + name + ".webp"}
      alt=""
    />
  );
}
