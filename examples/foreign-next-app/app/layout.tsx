import type { ReactNode } from 'react';

import { FrameShell } from './frame-shell';

export const metadata = { title: 'ARDOR - foreign Next.js app in a frame' };

export default function RootLayout(props: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <FrameShell>{props.children}</FrameShell>
      </body>
    </html>
  );
}
