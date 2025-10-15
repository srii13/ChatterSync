// E:\ChatterSync\models\Message.js

const mongoose = require('mongoose');
const Schema = mongoose.Schema; 

const MessageSchema = new Schema({
    // Fields for User-to-User tracking
    senderId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    receiverId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    conversationId: { type: String, required: true }, 

    // Message Content
    user: { type: String, required: true }, // Username string for display convenience
    text: { type: String, required: true },
    timestamp: { type: Date, default: Date.now },
});

module.exports = mongoose.model('Message', MessageSchema);