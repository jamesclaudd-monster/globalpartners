
import { ImageResponse } from "next/og";

export const size = {
  width: 64,
  height: 64,
};

export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#12191f",
          borderRadius: 14,
        }}
      >
        <svg width="64" height="64" viewBox="0 0 64 64">
          <path
            d="M32 6 L39 25 L58 32 L39 39 L32 58 L25 39 L6 32 L25 25Z"
            fill="#c4f77b"
          />
        </svg>
      </div>
    ),
    { ...size }
  );
}
