import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import PanelAccessBoundary from '../src/components/panel-access-boundary';

let nextInstance = 0;

function StatefulProbe() {
  const [instance] = useState(() => ++nextInstance);
  return <span data-testid="access-instance">{instance}</span>;
}

test('changing among User, Project Desk, and Admin remounts the access guard', () => {
  nextInstance = 0;
  const { rerender } = render(
    <PanelAccessBoundary panel="user"><StatefulProbe /></PanelAccessBoundary>,
  );
  expect(screen.getByTestId('access-instance')).toHaveTextContent('1');

  rerender(
    <PanelAccessBoundary panel="project_desk"><StatefulProbe /></PanelAccessBoundary>,
  );
  expect(screen.getByTestId('access-instance')).toHaveTextContent('2');

  rerender(
    <PanelAccessBoundary panel="admin"><StatefulProbe /></PanelAccessBoundary>,
  );
  expect(screen.getByTestId('access-instance')).toHaveTextContent('3');
});
