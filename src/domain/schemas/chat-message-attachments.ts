import { Schema } from "effect"

import { UPDATE_ATTACHMENT_FIELDS } from "./attachments.js"
import { AttachmentDescription, AttachmentFileName, Base64FileData, LocalFilePath } from "./domain-values.js"
import { toDraft07JsonSchema, withExactlyOneRequired, withJsonSchemaPropertyDescriptions } from "./json-schema.js"
import {
  assertUpdateFields,
  atLeastOneUpdateFieldMessage,
  AttachmentId,
  ChannelIdentifier,
  DEFAULT_LIMIT,
  DirectMessageIdentifier,
  hasAtLeastOneDefined,
  LimitParam,
  MessageId,
  MimeType,
  ThreadReplyId,
  UrlString,
  withAtLeastOneRequired
} from "./shared.js"
import {
  UPLOAD_BASE64_DATA_DESCRIPTION,
  UPLOAD_FILE_PATH_DESCRIPTION,
  UPLOAD_FILE_URL_DESCRIPTION,
  UPLOAD_SOURCE_FIELD_DESCRIPTIONS
} from "./upload-source.js"

export * from "./chat-message-attachment-results.js"

const ChannelMessageTargetSchema = Schema.Struct({
  kind: Schema.Literal("channel_message"),
  channel: ChannelIdentifier.annotate({ description: "Channel name or ID containing the message." }),
  messageId: MessageId.annotate({ description: "Channel message ID." })
})

const DmMessageTargetSchema = Schema.Struct({
  kind: Schema.Literal("dm_message"),
  dm: DirectMessageIdentifier.annotate({
    description: "Direct-message conversation: either the DM `_id` or a one-to-one participant display name."
  }),
  messageId: MessageId.annotate({ description: "Direct-message message ID." })
})

const ThreadReplyTargetSchema = Schema.Struct({
  kind: Schema.Literal("thread_reply"),
  channel: ChannelIdentifier.annotate({ description: "Channel name or ID containing the parent message." }),
  messageId: MessageId.annotate({ description: "Parent channel message ID." }),
  replyId: ThreadReplyId.annotate({ description: "Thread reply ID." })
})

const ChatMessageAttachmentTargetSchema = Schema.Union([
  ChannelMessageTargetSchema,
  DmMessageTargetSchema,
  ThreadReplyTargetSchema
])
export type ChatMessageAttachmentTarget = Schema.Schema.Type<typeof ChatMessageAttachmentTargetSchema>

const ChatMessageAttachmentFileFields = {
  filename: AttachmentFileName.annotate({
    description: "Name of the file to attach to the chat message or thread reply."
  }),
  contentType: Schema.optional(
    MimeType.annotate({
      description:
        "MIME type of the file, such as image/png or application/pdf. Optional: inferred from the filename extension, falling back to application/octet-stream."
    })
  ),
  filePath: Schema.optional(LocalFilePath.annotate({ description: UPLOAD_FILE_PATH_DESCRIPTION })),
  fileUrl: Schema.optional(UrlString.annotate({ description: UPLOAD_FILE_URL_DESCRIPTION })),
  data: Schema.optional(Base64FileData.annotate({ description: UPLOAD_BASE64_DATA_DESCRIPTION })),
  description: Schema.optional(AttachmentDescription.annotate({ description: "Optional attachment description." })),
  pinned: Schema.optional(Schema.Boolean.annotate({ description: "Whether the attachment should be pinned." }))
} as const

const CHAT_MESSAGE_ATTACHMENT_FILE_SOURCE_FIELDS = ["filePath", "fileUrl", "data"] as const
const chatMessageAttachmentExactlyOneFileSourceMessage = `Provide exactly one of ${CHAT_MESSAGE_ATTACHMENT_FILE_SOURCE_FIELDS.join(
  ", "
)}.`
const requireExactlyOneAttachmentFileSource = (params: {
  readonly filePath?: unknown
  readonly fileUrl?: unknown
  readonly data?: unknown
}) =>
  CHAT_MESSAGE_ATTACHMENT_FILE_SOURCE_FIELDS.filter((field) => params[field] !== undefined).length === 1 ||
  chatMessageAttachmentExactlyOneFileSourceMessage

const ListChatMessageAttachmentsParamsSchema = Schema.Struct({
  target: ChatMessageAttachmentTargetSchema,
  limit: Schema.optional(
    LimitParam.annotate({ description: `Maximum number of attachments to return (default: ${DEFAULT_LIMIT}).` })
  )
}).annotate({
  title: "ListChatMessageAttachmentsParams",
  description: "Parameters for listing files attached directly to a Huly chat message or thread reply."
})
export type ListChatMessageAttachmentsParams = Schema.Schema.Type<typeof ListChatMessageAttachmentsParamsSchema>

const GetChatMessageAttachmentParamsSchema = Schema.Struct({
  target: ChatMessageAttachmentTargetSchema,
  attachmentId: AttachmentId.annotate({
    description: "Attachment ID. Must belong directly to the resolved chat message target."
  })
}).annotate({
  title: "GetChatMessageAttachmentParams",
  description: "Parameters for retrieving one file attached directly to a Huly chat message or thread reply."
})
export type GetChatMessageAttachmentParams = Schema.Schema.Type<typeof GetChatMessageAttachmentParamsSchema>

const AddChatMessageAttachmentParamsSchema = Schema.Struct({
  target: ChatMessageAttachmentTargetSchema,
  ...ChatMessageAttachmentFileFields
})
  .pipe(Schema.check(Schema.makeFilter(requireExactlyOneAttachmentFileSource)))
  .annotate({
    title: "AddChatMessageAttachmentParams",
    description: `Parameters for adding a file to a Huly chat message or thread reply. ${chatMessageAttachmentExactlyOneFileSourceMessage}`
  })
export type AddChatMessageAttachmentParams = Schema.Schema.Type<typeof AddChatMessageAttachmentParamsSchema>

const UPDATE_CHAT_MESSAGE_ATTACHMENT_FIELDS = UPDATE_ATTACHMENT_FIELDS

const UpdateChatMessageAttachmentParamsSchema = Schema.Struct({
  target: ChatMessageAttachmentTargetSchema,
  attachmentId: AttachmentId.annotate({
    description: "Attachment ID. Must belong directly to the resolved chat message target."
  }),
  description: Schema.optional(
    Schema.NullOr(AttachmentDescription).annotate({ description: "New description; use null to clear it." })
  ),
  pinned: Schema.optional(Schema.Boolean.annotate({ description: "Pin or unpin the attachment." }))
})
  .pipe(
    Schema.check(
      Schema.makeFilter((params) =>
        hasAtLeastOneDefined(params, UPDATE_CHAT_MESSAGE_ATTACHMENT_FIELDS)
          ? undefined
          : atLeastOneUpdateFieldMessage(UPDATE_CHAT_MESSAGE_ATTACHMENT_FIELDS)
      )
    )
  )
  .annotate({
    title: "UpdateChatMessageAttachmentParams",
    description: `Parameters for updating chat message attachment metadata. ${atLeastOneUpdateFieldMessage(
      UPDATE_CHAT_MESSAGE_ATTACHMENT_FIELDS
    )}`
  })
export type UpdateChatMessageAttachmentParams = Schema.Schema.Type<typeof UpdateChatMessageAttachmentParamsSchema>
assertUpdateFields<UpdateChatMessageAttachmentParams>()(
  ["target", "attachmentId"],
  UPDATE_CHAT_MESSAGE_ATTACHMENT_FIELDS
)

const DeleteChatMessageAttachmentParamsSchema = GetChatMessageAttachmentParamsSchema.annotate({
  title: "DeleteChatMessageAttachmentParams",
  description: "Parameters for permanently deleting a file attached directly to a Huly chat message or thread reply."
})
export type DeleteChatMessageAttachmentParams = Schema.Schema.Type<typeof DeleteChatMessageAttachmentParamsSchema>

type PropertyKeyOfUnion<T> = T extends T ? keyof T : never

type ChatMessageAttachmentDescriptionField =
  | keyof AddChatMessageAttachmentParams
  | keyof GetChatMessageAttachmentParams
  | keyof ListChatMessageAttachmentsParams
  | keyof UpdateChatMessageAttachmentParams

const CHAT_MESSAGE_ATTACHMENT_FIELD_DESCRIPTIONS = {
  target:
    "Chat attachment target. Use channel_message for a channel message, dm_message for a direct-message message, or thread_reply for a thread reply.",
  limit: `Maximum number of matching attachments to return (default: ${DEFAULT_LIMIT}).`,
  attachmentId: "Attachment ID. Must belong directly to the resolved chat message target.",
  filename: "Name of the file to attach to the chat message or thread reply.",
  contentType:
    "MIME type of the file, such as image/png or application/pdf. Optional: inferred from the filename extension, falling back to application/octet-stream.",
  ...UPLOAD_SOURCE_FIELD_DESCRIPTIONS,
  description: "Optional attachment description. Use null on update to clear it.",
  pinned: "Whether the attachment should be pinned."
} satisfies Readonly<Record<ChatMessageAttachmentDescriptionField, string>>

type ChatMessageAttachmentTargetDescriptionField = PropertyKeyOfUnion<ChatMessageAttachmentTarget>

const CHAT_MESSAGE_ATTACHMENT_TARGET_FIELD_DESCRIPTIONS = {
  kind: "Target kind: channel_message, dm_message, or thread_reply.",
  channel: "Channel name or ID. Required for channel_message and thread_reply targets.",
  dm: "Direct-message conversation ID or one-to-one participant display name.",
  messageId: "Existing message ID. For thread_reply, this is the parent channel message ID.",
  replyId: "Existing thread reply ID."
} satisfies Readonly<Record<ChatMessageAttachmentTargetDescriptionField, string>>

const JsonSchemaArraySchema = Schema.Array(Schema.Unknown)
const JsonSchemaRecordSchema = Schema.Record(Schema.String, Schema.Unknown)

const withRootSchemaMetadata = (schema: object, title: string, description: string): object => ({
  ...schema,
  title,
  description
})

const chatMessageAttachmentJsonSchema = (schema: Schema.Constraint): object => {
  const jsonSchema = withJsonSchemaPropertyDescriptions(
    toDraft07JsonSchema(schema),
    CHAT_MESSAGE_ATTACHMENT_FIELD_DESCRIPTIONS
  )
  const root = Schema.decodeUnknownSync(JsonSchemaRecordSchema)(jsonSchema)
  const properties = Schema.decodeUnknownSync(JsonSchemaRecordSchema)(root.properties)
  const target = Schema.decodeUnknownSync(JsonSchemaRecordSchema)(properties.target)
  const anyOf = Schema.decodeUnknownSync(JsonSchemaArraySchema)(target.anyOf)

  return {
    ...jsonSchema,
    properties: {
      ...properties,
      target: {
        ...target,
        anyOf: anyOf.map((variant) => {
          const variantRecord = Schema.decodeUnknownSync(JsonSchemaRecordSchema)(variant)
          return withJsonSchemaPropertyDescriptions(variantRecord, CHAT_MESSAGE_ATTACHMENT_TARGET_FIELD_DESCRIPTIONS)
        })
      }
    }
  }
}

const withExactlyOneChatMessageAttachmentFileSource = (schema: object): object =>
  withExactlyOneRequired(schema, CHAT_MESSAGE_ATTACHMENT_FILE_SOURCE_FIELDS)

export const listChatMessageAttachmentsParamsJsonSchema = chatMessageAttachmentJsonSchema(
  ListChatMessageAttachmentsParamsSchema
)
export const getChatMessageAttachmentParamsJsonSchema = chatMessageAttachmentJsonSchema(
  GetChatMessageAttachmentParamsSchema
)
export const addChatMessageAttachmentParamsJsonSchema = withExactlyOneChatMessageAttachmentFileSource(
  withRootSchemaMetadata(
    chatMessageAttachmentJsonSchema(AddChatMessageAttachmentParamsSchema),
    "AddChatMessageAttachmentParams",
    `Parameters for adding a file to a Huly chat message or thread reply. ${chatMessageAttachmentExactlyOneFileSourceMessage}`
  )
)
export const updateChatMessageAttachmentParamsJsonSchema = withAtLeastOneRequired(
  chatMessageAttachmentJsonSchema(UpdateChatMessageAttachmentParamsSchema),
  UPDATE_CHAT_MESSAGE_ATTACHMENT_FIELDS
)
export const deleteChatMessageAttachmentParamsJsonSchema = chatMessageAttachmentJsonSchema(
  DeleteChatMessageAttachmentParamsSchema
)

export const parseListChatMessageAttachmentsParams = Schema.decodeUnknownEffect(ListChatMessageAttachmentsParamsSchema)
export const parseGetChatMessageAttachmentParams = Schema.decodeUnknownEffect(GetChatMessageAttachmentParamsSchema)
export const parseAddChatMessageAttachmentParams = Schema.decodeUnknownEffect(AddChatMessageAttachmentParamsSchema)
export const parseUpdateChatMessageAttachmentParams = Schema.decodeUnknownEffect(
  UpdateChatMessageAttachmentParamsSchema
)
export const parseDeleteChatMessageAttachmentParams = Schema.decodeUnknownEffect(
  DeleteChatMessageAttachmentParamsSchema
)
