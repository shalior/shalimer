export class NotFoundError extends Error {
	constructor(id?: number | string, entity = "todo") {
		super(id !== undefined ? `No ${entity} with id ${id}.` : "Not Found");
		this.name = "NotFoundError";
	}
}
