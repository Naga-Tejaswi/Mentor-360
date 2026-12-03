import Notification from "../models/Notification.js";

export async function createNotification({
  recipient,
  type,
  title,
  message,
  resourceType,
  resourceId,
  eventKey,
}) {
  if (!recipient) return null;
  if (eventKey) {
    try {
      const result = await Notification.updateOne(
        { eventKey },
        {
          $setOnInsert: {
            recipient,
            type,
            title,
            message,
            resourceType,
            resourceId,
            eventKey,
          },
        },
        { upsert: true, runValidators: true },
      );
      if (result.upsertedCount) {
        return Notification.findOne({ eventKey }).lean();
      }
      return null;
    } catch (error) {
      if (error.code === 11000) return null;
      throw error;
    }
  }
  return Notification.create({ recipient, type, title, message, resourceType, resourceId });
}
