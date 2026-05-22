const mongoose = require('mongoose');

// Answer schema - stores canvas image + text answer per question
const AnswerSchema = new mongoose.Schema({
  questionIndex: { type: Number, required: true },
  canvasImage: { type: String, default: null },   // base64 PNG from canvas
  textAnswer: { type: String, default: '' },
  savedAt: { type: Date, default: Date.now }
});

// Session schema - one per day per PDF name
const SessionSchema = new mongoose.Schema({
  date: { type: String, required: true },          // "2024-06-15"
  answers: [AnswerSchema]
});

// Main PDF document schema
const PdfDocSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true }, // user-given name, unique key
  questions: [{ type: String }],                        // extracted questions array
  sessions: [SessionSchema],                            // daily sessions
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('PdfDoc', PdfDocSchema);
