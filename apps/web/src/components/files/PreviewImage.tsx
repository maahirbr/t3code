import { lazy, Suspense } from "react";

import { FileSurfaceLoading } from "./fileSurfaceChrome";

const PreviewImageContent = lazy(() => import("./PreviewImageContent"));

export function PreviewImage(props: {
  readonly src: string;
  readonly name: string;
  readonly mimeType?: string;
  readonly onError?: (message: string) => void;
  readonly isLocalFile?: boolean;
}) {
  return (
    <div
      data-mocha-broadcast-media="" // mocha-layer: broadcast
      className="flex min-h-0 flex-1 flex-col"
    >
      <Suspense fallback={<FileSurfaceLoading />}>
        <PreviewImageContent {...props} />
      </Suspense>
    </div>
  );
}
