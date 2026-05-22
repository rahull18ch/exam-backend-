require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const multer = require('multer');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const PdfDoc = require('./models/PdfDoc');

const app = express();

const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
// TEST ROUTE
app.get('/', (req, res) => {
  res.json({
    success: true,
    message: 'Backend is running successfully 🚀'
  });
});
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    ALLOWED_TYPES.includes(file.mimetype)
      ? cb(null, true)
      : cb(new Error('Only PDF, JPG, PNG, WEBP files allowed'));
  }
});

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

app.use(cors());
app.use(express.json({ limit: '50mb' }));

mongoose.connect(process.env.MONGODB_URI)
  .then(() => console.log('MongoDB connected'))
  .catch(err => console.error('MongoDB error:', err));

function todayStr() {
  return new Date().toISOString().split('T')[0];
}

async function extractQuestionsFromFile(buffer, mimeType) {
  const model = genAI.getGenerativeModel({ model: 'gemini-flash-latest' });

  const prompt = `This is an exam question paper. It may be a PDF or a photo of a question paper.
Look at it carefully and extract ALL the exam questions you can see.
Return a JSON array of strings. Each string is one complete question including its options (A, B, C, D) if present.
Number them in the order they appear.
Do NOT include page headers, footers, instructions, watermarks, or non-question content.
Return ONLY a valid JSON array, no markdown, no backticks, no explanation.
Example: ["1. What is angle between both hands at 7:30? (A) 35° (B) 45° (C) 37.5° (D) 47.5°", "2. ..."]`;

  const result = await model.generateContent([
    {
      inlineData: {
        mimeType: mimeType,
        data: buffer.toString('base64')
      }
    },
    { text: prompt }
  ]);

  const response = result.response.text().trim();
  const cleaned = response.replace(/```json|```/g, '').trim();
  return JSON.parse(cleaned);
}

app.post('/api/upload', upload.single('pdf'), async (req, res) => {
  try {
    const { name } = req.body;
    if (!name || !req.file) return res.status(400).json({ error: 'Name and file required' });

    const trimmedName = name.trim();
    const questions = await extractQuestionsFromFile(req.file.buffer, req.file.mimetype);

    if (!questions || questions.length === 0) {
      return res.status(400).json({ error: 'No questions found in this file.' });
    }

    let doc = await PdfDoc.findOne({ name: trimmedName });
    if (doc) {
      doc.questions = questions;
      doc.updatedAt = new Date();
      await doc.save();
      return res.json({ message: 'Existing document updated', doc, isNew: false });
    } else {
      doc = await PdfDoc.create({ name: trimmedName, questions, sessions: [] });
      return res.json({ message: 'New document created', doc, isNew: true });
    }
  } catch (err) {
    console.error('Upload error:', err);
    res.status(500).json({ error: err.message || 'Server error during upload' });
  }
});

app.get('/api/docs', async (req, res) => {
  try {
    const docs = await PdfDoc.find({}, { name: 1, createdAt: 1, updatedAt: 1, 'sessions.date': 1, questions: 1 });
    res.json(docs);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/docs/:id', async (req, res) => {
  try {
    const doc = await PdfDoc.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Not found' });
    res.json(doc);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/docs/:id', async (req, res) => {
  try {
    await PdfDoc.findByIdAndDelete(req.params.id);
    res.json({ message: 'Deleted successfully' });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/docs/:id/answer', async (req, res) => {
  try {
    const { questionIndex, canvasImage, textAnswer } = req.body;
    const today = todayStr();
    const doc = await PdfDoc.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Not found' });

    let session = doc.sessions.find(s => s.date === today);
    if (!session) {
      doc.sessions.push({ date: today, answers: [] });
      session = doc.sessions[doc.sessions.length - 1];
    }

    const existing = session.answers.find(a => a.questionIndex === questionIndex);
    if (existing) {
      existing.canvasImage = canvasImage;
      existing.textAnswer = textAnswer;
      existing.savedAt = new Date();
    } else {
      session.answers.push({ questionIndex, canvasImage, textAnswer });
    }

    doc.updatedAt = new Date();
    await doc.save();
    res.json({ message: 'Answer saved', date: today });
  } catch (err) {
    console.error('Save answer error:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/docs/:id/answers/:date', async (req, res) => {
  try {
    const doc = await PdfDoc.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Not found' });
    const session = doc.sessions.find(s => s.date === req.params.date);
    res.json(session || { date: req.params.date, answers: [] });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));