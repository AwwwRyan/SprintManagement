"use client";

/** Builds page writes (Firestore rules check who may add and delete). */
import { deleteDoc, doc, serverTimestamp, setDoc, collection } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import type { BuildFormValues } from "@/lib/builds";

export async function createBuild(values: BuildFormValues, taskKeys: string[], actorId: string): Promise<string> {
  const ref = doc(collection(db(), "builds"));
  await setDoc(ref, {
    appTypeId: values.appTypeId,
    environment: values.environment,
    version: values.version,
    url: values.url,
    sprintId: values.sprintId,
    notes: values.notes,
    taskIds: values.taskIds,
    taskKeys,
    createdBy: actorId,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export async function deleteBuild(buildId: string): Promise<void> {
  await deleteDoc(doc(db(), "builds", buildId));
}
