import { Fragment, type ReactNode } from 'react';

type PanelKey = 'user' | 'project_desk' | 'admin';

export default function PanelAccessBoundary({
  panel,
  children,
}: {
  panel: PanelKey;
  children: ReactNode;
}) {
  return <Fragment key={panel}>{children}</Fragment>;
}
