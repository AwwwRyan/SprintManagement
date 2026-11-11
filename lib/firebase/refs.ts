"use client";

/** Typed collection/document references (Firestore `withConverter`). */
import {
  collection,
  doc,
  type DocumentData,
  type FirestoreDataConverter,
  type QueryDocumentSnapshot,
  type SnapshotOptions,
  type WithFieldValue,
} from "firebase/firestore";
import type { Build, Activity, AppType, AppUser, Attachment, AttachmentChunk, Comment, Module, PresenceViewer, Sprint, SprintReport, Suggestion, Task } from "@/types";
import { db } from "./client";
import { normalizeAssignees, normalizeStatus, normalizeType } from "@/lib/task-model";

/**
 * Tasks written before the 2026-10-22 workflow change may still hold old values
 * (status "todo", type "requirement", single assigneeId, severity); read them as the new model.
 */
function normalizeTaskData(data: DocumentData): DocumentData {
  const { assigneeId: _legacyAssignee, severity: _legacySeverity, ...rest } = data;
  void _legacyAssignee;
  void _legacySeverity;
  return {
    ...rest,
    status: normalizeStatus(data.status),
    type: normalizeType(data.type),
    assigneeIds: normalizeAssignees(data),
    sprintHistory: Array.isArray(data.sprintHistory)
      ? data.sprintHistory.map((h: DocumentData) => ({ ...h, finalStatusInSprint: normalizeStatus(h.finalStatusInSprint) }))
      : [],
  };
}

/**
 * Generic converter: exposes the doc id as `id` on read and strips `id` on write.
 * `defaults` backfills fields that may be missing on older documents.
 */
function converter<T extends { id: string }>(
  defaults: Partial<Omit<T, "id">> = {},
  normalize: (data: DocumentData) => DocumentData = (d) => d,
): FirestoreDataConverter<T> {
  return {
    toFirestore(model: WithFieldValue<T>): DocumentData {
      const { id: _id, ...rest } = model as WithFieldValue<T> & { id?: unknown };
      void _id;
      return rest;
    },
    fromFirestore(snap: QueryDocumentSnapshot, options?: SnapshotOptions): T {
      // "estimate" gives pending serverTimestamp()s a local value instead of null.
      const data = snap.data({ serverTimestamps: "estimate", ...options });
      return { ...defaults, ...normalize(data), id: snap.id } as T;
    },
  };
}

const taskDefaults: Partial<Omit<Task, "id">> = {
  suggestionId: null,
  description: "",
  descriptionText: "",
  moduleId: null,
  assigneeIds: [],
  estimatedHours: null,
  actualHours: null,
  dueDate: null,
  releaseDate: null,
  environment: "",
  remarks: "",
  stepsToReproduce: "",
  expectedResult: "",
  actualResult: "",
  attachmentCount: 0,
  carryOverCount: 0,
  sprintHistory: [],
};

export const converters = {
  user: converter<AppUser>({ designation: "", active: true, avatarColor: null, assignable: true, productOwner: false }),
  appType: converter<AppType>(),
  module: converter<Module>(),
  sprint: converter<Sprint>({ goal: "", closedAt: null, closedBy: null }),
  task: converter<Task>(taskDefaults, normalizeTaskData),
  comment: converter<Comment>({ editedAt: null }),
  attachment: converter<Attachment>({ chunkCount: 0, thumbDataUrl: "" }),
  chunk: converter<AttachmentChunk>(),
  activity: converter<Activity>({ field: null, oldValue: null, newValue: null }),
  report: converter<SprintReport>(),
  presence: converter<PresenceViewer>({ viewingTaskId: null }),
  build: converter<Build>({ sprintId: null, notes: "", taskIds: [], taskKeys: [] }),
  suggestion: converter<Suggestion>({
    details: "",
    imageCount: 0,
    coverThumb: "",
    declineReason: "",
    taskId: null,
    taskKey: null,
    sprintId: null,
    sprintName: null,
    handledBy: null,
  }),
};

export const col = {
  users: () => collection(db(), "users").withConverter(converters.user),
  appTypes: () => collection(db(), "appTypes").withConverter(converters.appType),
  modules: () => collection(db(), "modules").withConverter(converters.module),
  sprints: () => collection(db(), "sprints").withConverter(converters.sprint),
  tasks: () => collection(db(), "tasks").withConverter(converters.task),
  comments: (taskId: string) => collection(db(), "tasks", taskId, "comments").withConverter(converters.comment),
  attachments: (taskId: string) =>
    collection(db(), "tasks", taskId, "attachments").withConverter(converters.attachment),
  suggestions: () => collection(db(), "suggestions").withConverter(converters.suggestion),
  builds: () => collection(db(), "builds").withConverter(converters.build),
  /** suggestion screenshots: same shape as task attachments (metadata + chunks) */
  suggestionImages: (suggestionId: string) =>
    collection(db(), "suggestions", suggestionId, "images").withConverter(converters.attachment),
  activity: (taskId: string) => collection(db(), "tasks", taskId, "activity").withConverter(converters.activity),
  reports: () => collection(db(), "sprintReports").withConverter(converters.report),
  viewers: (sprintId: string) =>
    collection(db(), "presence", sprintId, "viewers").withConverter(converters.presence),
};

export const ref = {
  user: (uid: string) => doc(col.users(), uid),
  appType: (id: string) => doc(col.appTypes(), id),
  module: (id: string) => doc(col.modules(), id),
  sprint: (id: string) => doc(col.sprints(), id),
  task: (id: string) => doc(col.tasks(), id),
  comment: (taskId: string, id: string) => doc(col.comments(taskId), id),
  attachment: (taskId: string, id: string) => doc(col.attachments(taskId), id),
  report: (sprintId: string) => doc(col.reports(), sprintId),
  viewer: (sprintId: string, uid: string) => doc(col.viewers(sprintId), uid),
  /** Raw (unconverted) refs for docs that are written with FieldValues. */
  taskCounter: () => doc(db(), "counters", "tasks"),
  activeSprintMeta: () => doc(db(), "meta", "activeSprint"),
};
