/**
 * Interview Controller
 * Generate questions, evaluate answers, manage sessions
 */
const Interview = require('../models/interview');
const { Job } = require('../models/assosiations');
const Resume = require('../models/resume');
const { generateQuestions, generateNextQuestion } = require('../services/interview/generator.service');
const { evaluateAnswer, summarizeSession } = require('../services/interview/evaluator.service');

async function getJobAndResumeContext(userId, jobId) {
  let jobTitle = 'General Software Engineer';
  let jobRequirements = '';
  if (jobId) {
    const job = await Job.findByPk(jobId);
    if (job) {
      jobTitle = job.title;
      jobRequirements = Array.isArray(job.requirements) ? job.requirements.join(', ') : (job.requirements || '');
    }
  }
  const resume = await Resume.findOne({ where: { userId, status: 'ready' }, order: [['createdAt', 'DESC']] });
  const candidateSkills = resume?.skills || [];
  return { jobTitle, jobRequirements, candidateSkills };
}

/**
 * POST /api/v1/interview/generate
 */
const generateInterview = async (req, res) => {
  try {
    const { jobId, type = 'technical', difficulty = 'mid', count = 5 } = req.body;
    if (!['technical', 'behavioral', 'hr', 'system_design'].includes(type)) {
      return res.status(400).json({ success: false, message: 'Invalid interview type.' });
    }

    let jobTitle = 'General Software Engineer';
    let jobRequirements = '';
    if (jobId) {
      const job = await Job.findByPk(jobId);
      if (job) {
        jobTitle = job.title;
        jobRequirements = Array.isArray(job.requirements) ? job.requirements.join(', ') : (job.requirements || '');
      }
    }

    const resume = await Resume.findOne({ where: { userId: req.id, status: 'ready' }, order: [['createdAt', 'DESC']] });
    const candidateSkills = resume?.skills || [];

    const questions = await generateQuestions({
      type, difficulty, jobTitle, jobRequirements, candidateSkills,
      count: Math.min(count, 10),
    });

    const interview = await Interview.create({
      userId: req.id,
      jobId: jobId || null,
      type, difficulty,
      questions,
      answers: [],
      evaluations: [],
      status: 'in_progress',
    });

    return res.status(201).json({ success: true, data: interview });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || 'Failed to generate questions.' });
  }
};

/**
 * POST /api/v1/interview/:id/answer
 * Evaluate a single answer, track Q&A/progress, and automatically generate the next unique question.
 */
const submitSingleAnswer = async (req, res) => {
  try {
    const interview = await Interview.findByPk(req.params.id);
    if (!interview) return res.status(404).json({ success: false, message: 'Interview not found.' });
    if (interview.userId !== req.id) return res.status(403).json({ success: false, message: 'Not authorized.' });

    const { questionIndex = 0, answer = '', autoGenerateNext = true } = req.body;
    const questions = Array.isArray(interview.questions) ? [...interview.questions] : [];

    if (questionIndex < 0 || questionIndex >= questions.length) {
      return res.status(400).json({ success: false, message: 'Invalid question index.' });
    }
    if (!String(answer).trim()) {
      return res.status(400).json({ success: false, message: 'Please provide an answer before submitting.' });
    }

    const currentQ = questions[questionIndex];
    const evaluation = await evaluateAnswer(
      currentQ.question,
      currentQ.type,
      currentQ.expectedTopics,
      answer.trim()
    );

    const updatedAnswers = Array.isArray(interview.answers) ? [...interview.answers] : [];
    const updatedEvaluations = Array.isArray(interview.evaluations) ? [...interview.evaluations] : [];

    updatedAnswers[questionIndex] = answer.trim();
    updatedEvaluations[questionIndex] = evaluation;

    let nextQuestion = null;
    const isLatestQuestion = questionIndex === questions.length - 1;

    if (autoGenerateNext && isLatestQuestion) {
      const ctx = await getJobAndResumeContext(req.id, interview.jobId);
      nextQuestion = await generateNextQuestion({
        type: interview.type,
        difficulty: interview.difficulty,
        jobTitle: ctx.jobTitle,
        jobRequirements: ctx.jobRequirements,
        candidateSkills: ctx.candidateSkills,
        excludeQuestions: questions.map(q => q.question),
      });
      if (nextQuestion) {
        questions.push(nextQuestion);
      }
    }

    const validScores = updatedEvaluations
      .filter(ev => ev && typeof ev.score === 'number')
      .map(ev => ev.score);
    const averageScore10 = validScores.length > 0
      ? Math.round((validScores.reduce((a, b) => a + b, 0) / validScores.length) * 10) / 10
      : 0;
    const overallScore = validScores.length > 0
      ? Math.round((validScores.reduce((a, b) => a + b, 0) / (validScores.length * 10)) * 100)
      : null;

    await interview.update({
      questions,
      answers: updatedAnswers,
      evaluations: updatedEvaluations,
      overallScore,
    });

    const answeredCount = updatedAnswers.filter(a => typeof a === 'string' && a.trim().length > 0).length;

    return res.json({
      success: true,
      data: {
        interview,
        evaluation,
        questionIndex,
        nextQuestion,
        progress: {
          answeredCount,
          totalQuestions: questions.length,
          averageScore10,
          overallScore,
        },
      },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || 'Failed to evaluate answer.' });
  }
};

/**
 * POST /api/v1/interview/:id/next-question
 * Generate and append a new unique question for continued practice without resetting the session.
 */
const nextInterviewQuestion = async (req, res) => {
  try {
    const interview = await Interview.findByPk(req.params.id);
    if (!interview) return res.status(404).json({ success: false, message: 'Interview not found.' });
    if (interview.userId !== req.id) return res.status(403).json({ success: false, message: 'Not authorized.' });

    const questions = Array.isArray(interview.questions) ? [...interview.questions] : [];
    const ctx = await getJobAndResumeContext(req.id, interview.jobId);

    const nextQuestion = await generateNextQuestion({
      type: interview.type,
      difficulty: interview.difficulty,
      jobTitle: ctx.jobTitle,
      jobRequirements: ctx.jobRequirements,
      candidateSkills: ctx.candidateSkills,
      excludeQuestions: questions.map(q => q.question),
    });

    questions.push(nextQuestion);
    await interview.update({ questions });

    return res.json({
      success: true,
      data: {
        interview,
        nextQuestion,
        nextIndex: questions.length - 1,
      },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || 'Failed to generate next question.' });
  }
};

/**
 * POST /api/v1/interview/:id/evaluate
 */
const evaluateInterview = async (req, res) => {
  try {
    const interview = await Interview.findByPk(req.params.id);
    if (!interview) return res.status(404).json({ success: false, message: 'Interview not found.' });
    if (interview.userId !== req.id) return res.status(403).json({ success: false, message: 'Not authorized.' });

    const { answers } = req.body;
    if (!answers || !Array.isArray(answers)) {
      return res.status(400).json({ success: false, message: 'Answers array is required.' });
    }

    const existingAnswers = Array.isArray(interview.answers) ? interview.answers : [];
    const existingEvals = Array.isArray(interview.evaluations) ? interview.evaluations : [];
    const evaluations = [];

    for (let i = 0; i < interview.questions.length; i++) {
      const q = interview.questions[i];
      const answer = (answers[i] || '').trim();
      if (answer) {
        if (existingEvals[i] && (existingAnswers[i] || '').trim() === answer) {
          evaluations.push(existingEvals[i]);
        } else {
          const evaluation = await evaluateAnswer(q.question, q.type, q.expectedTopics, answer);
          evaluations.push(evaluation);
        }
      } else {
        evaluations.push({ score: 0, strengths: [], weaknesses: ['No answer provided'], improvedAnswer: '', tips: ['Try to provide an answer next time'] });
      }
    }

    const answeredIndices = answers
      .map((a, idx) => ((a || '').trim() ? idx : -1))
      .filter(idx => idx !== -1);

    const summaryQuestions = answeredIndices.length > 0
      ? answeredIndices.map(idx => interview.questions[idx])
      : interview.questions;
    const summaryAnswers = answeredIndices.length > 0
      ? answeredIndices.map(idx => answers[idx])
      : answers;
    const summaryEvals = answeredIndices.length > 0
      ? answeredIndices.map(idx => evaluations[idx])
      : evaluations;

    const sessionSummary = await summarizeSession(summaryQuestions, summaryAnswers, summaryEvals);

    await interview.update({
      answers,
      evaluations,
      overallScore: sessionSummary.overallScore,
      feedback: sessionSummary,
      status: 'completed',
    });

    return res.json({ success: true, data: { evaluations, summary: sessionSummary } });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || 'Evaluation failed.' });
  }
};

/**
 * GET /api/v1/interview/history
 */
const getInterviewHistory = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const { count, rows } = await Interview.findAndCountAll({
      where: { userId: req.id },
      order: [['createdAt', 'DESC']],
      limit,
      offset: (page - 1) * limit,
      attributes: ['id', 'type', 'difficulty', 'overallScore', 'status', 'createdAt', 'jobId'],
    });
    return res.json({ success: true, data: { interviews: rows, total: count, page, totalPages: Math.ceil(count / limit) } });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Failed to fetch history.' });
  }
};

/**
 * GET /api/v1/interview/:id
 */
const getInterviewById = async (req, res) => {
  try {
    const interview = await Interview.findByPk(req.params.id);
    if (!interview) return res.status(404).json({ success: false, message: 'Interview not found.' });
    if (interview.userId !== req.id) return res.status(403).json({ success: false, message: 'Not authorized.' });
    return res.json({ success: true, data: interview });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Failed to fetch interview.' });
  }
};

module.exports = {
  generateInterview,
  submitSingleAnswer,
  nextInterviewQuestion,
  evaluateInterview,
  getInterviewHistory,
  getInterviewById,
};
