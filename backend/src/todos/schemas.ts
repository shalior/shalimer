import { z } from "zod";

// Input rules shared by the REST API and the MCP tools.
export const titleSchema = z.string().min(1).max(500);
export const notesSchema = z.string().max(50000).nullable();
export const orderIdsSchema = z
	.array(z.number().int())
	.refine((items) => new Set(items).size === items.length, {
		message: "The ids must be distinct.",
	});
export const tagNameSchema = z.string().trim().min(1).max(50);
export const tagColorSchema = z.string().trim().max(30).nullable();
export const tagIdentifiersSchema = z.array(
	z.union([z.number().int(), z.string().trim().min(1).max(50)]),
);
