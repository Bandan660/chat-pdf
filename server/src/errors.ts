// An error whose message is safe and useful to show to the user.
// Anything else that goes wrong is logged on the server and shown as a generic message.
export class UserError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
