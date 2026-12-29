import { Prisma } from "@prisma/client";

// Students get their own copy of each module and lesson. Those copies must be ordered by
// the admin's original (position, then when the admin created it): the copy's own createdAt
// is only when it was handed to the student, so ties on position would come out scattered.

export const studentModuleOrder = [
    { courseModule: { sorting: { sort: "asc", nulls: "last" } } },
    { courseModule: { createdAt: "asc" } },
] satisfies Prisma.StudentModuleOrderByWithRelationInput[];

export const studentComponentOrder = [
    { moduleComponent: { sorting: { sort: "asc", nulls: "last" } } },
    { moduleComponent: { createdAt: "asc" } },
] satisfies Prisma.StudentModuleComponentOrderByWithRelationInput[];
