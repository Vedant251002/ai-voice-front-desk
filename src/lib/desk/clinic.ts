// The physio clinic profile, under the names the tests and older code use.
import { profileFor } from "./profiles";

const p = profileFor("clinic");

export const CLINIC = { ...p.business };
export const SERVICES = p.services;
export const HOURS = p.hours;
export const GREETING = p.business.greeting;
export const KNOWLEDGE = p.knowledge;
