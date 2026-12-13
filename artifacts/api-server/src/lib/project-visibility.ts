import { and, eq, isNotNull, isNull, or, type SQL } from "drizzle-orm";
import { projects, type Project } from "@workspace/db";

export function publicProjectCondition(): SQL {
  return and(
    eq(projects.isPubliclyVisible, true),
    or(eq(projects.status, "approved"), isNotNull(projects.publishedSnapshot)),
    isNull(projects.deletedAt),
  )!;
}

export function isPubliclyPublishedProject(project: Project): boolean {
  return project.deletedAt === null
    && project.isPubliclyVisible
    && (project.status === "approved" || project.publishedSnapshot !== null);
}
