export class StorageUnavailable extends Error {
 constructor(){super('Workspace storage unavailable');this.status=503;}
}
