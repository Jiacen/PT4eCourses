import * as legacy from "./store.legacy";
import * as postgres from "./store.postgres";
import { getStoreMode } from "./storeConfig";

function backend(): typeof legacy {
  if (process.env.MAINTENANCE_MODE === "1") throw new Error("系统维护中，请稍后重试");
  return getStoreMode() === "postgres" ? postgres : legacy;
}

export const listCatalogCourses: typeof legacy.listCatalogCourses = (...args) => backend().listCatalogCourses(...args);
export const findCatalogCourse: typeof legacy.findCatalogCourse = (...args) => backend().findCatalogCourse(...args);
export const searchCatalogCourses: typeof legacy.searchCatalogCourses = (...args) => backend().searchCatalogCourses(...args);
export const saveCatalogCourse: typeof legacy.saveCatalogCourse = (...args) => backend().saveCatalogCourse(...args);
export const saveCatalogCourses: typeof legacy.saveCatalogCourses = (...args) => backend().saveCatalogCourses(...args);
export const listCourses: typeof legacy.listCourses = (...args) => backend().listCourses(...args);
export const createCourse: typeof legacy.createCourse = (...args) => backend().createCourse(...args);
export const deleteCourse: typeof legacy.deleteCourse = (...args) => backend().deleteCourse(...args);
export const listMaterials: typeof legacy.listMaterials = (...args) => backend().listMaterials(...args);
export const createMaterial: typeof legacy.createMaterial = (...args) => backend().createMaterial(...args);
export const updateMaterialFile: typeof legacy.updateMaterialFile = (...args) => backend().updateMaterialFile(...args);
export const listEvents: typeof legacy.listEvents = (...args) => backend().listEvents(...args);
export const listArchivedEvents: typeof legacy.listArchivedEvents = (...args) => backend().listArchivedEvents(...args);
export const archiveExpiredEvents: typeof legacy.archiveExpiredEvents = (...args) => backend().archiveExpiredEvents(...args);
export const deleteArchivedEvents: typeof legacy.deleteArchivedEvents = (...args) => backend().deleteArchivedEvents(...args);
export const createEvent: typeof legacy.createEvent = (...args) => backend().createEvent(...args);
export const updateEvent: typeof legacy.updateEvent = (...args) => backend().updateEvent(...args);
export const setEventStatus: typeof legacy.setEventStatus = (...args) => backend().setEventStatus(...args);
export const listEventStudents: typeof legacy.listEventStudents = (...args) => backend().listEventStudents(...args);
export const replaceEventStudents: typeof legacy.replaceEventStudents = (...args) => backend().replaceEventStudents(...args);
export const findStudentEvents: typeof legacy.findStudentEvents = (...args) => backend().findStudentEvents(...args);
export const getStudentContext: typeof legacy.getStudentContext = (...args) => backend().getStudentContext(...args);
export const getMaterialForStudent: typeof legacy.getMaterialForStudent = (...args) => backend().getMaterialForStudent(...args);
export const logAccess: typeof legacy.logAccess = (...args) => backend().logAccess(...args);
export const setActiveStudentSession: typeof legacy.setActiveStudentSession = (...args) => backend().setActiveStudentSession(...args);
export const isActiveStudentSession: typeof legacy.isActiveStudentSession = (...args) => backend().isActiveStudentSession(...args);
export const listLogs: typeof legacy.listLogs = (...args) => backend().listLogs(...args);
