import { describe, expect, it } from "vitest";
import { photoUrl } from "./photoUrl";

describe("photoUrl", () => {
  it("asks Cloudinary for a smaller copy", () => {
    expect(photoUrl("https://res.cloudinary.com/drr5veysu/image/upload/v1/media/images/honey")).toBe(
      "https://res.cloudinary.com/drr5veysu/image/upload/f_auto,q_auto,c_limit,w_800/v1/media/images/honey",
    );
  });

  it.each(["", "/images/honey.jpg", "https://example.com/a.jpg"])("leaves %o alone", (url) => {
    expect(photoUrl(url)).toBe(url);
  });
});
