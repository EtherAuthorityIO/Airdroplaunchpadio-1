import { expect, test } from 'vitest';
import { getSubmitProjectForReviewUrl } from '@workspace/api-client-react';

test('generated project-review mutation targets the server submit route', () => {
  expect(getSubmitProjectForReviewUrl('project-id')).toBe('/api/project-desk/projects/project-id/submit');
});
