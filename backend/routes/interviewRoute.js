const express = require('express');
const isAuth = require('../middlewares/isAuth');
const { aiRateLimiter, embeddingRateLimiter } = require('../middlewares/rateLimiter');
const {
  generateInterview,
  submitSingleAnswer,
  nextInterviewQuestion,
  evaluateInterview,
  getInterviewHistory,
  getInterviewById,
} = require('../controllers/interviewController');

const router = express.Router();

router.post('/generate', isAuth, aiRateLimiter, generateInterview);
router.post('/:id/answer', isAuth, embeddingRateLimiter, submitSingleAnswer);
router.post('/:id/next-question', isAuth, embeddingRateLimiter, nextInterviewQuestion);
router.post('/:id/evaluate', isAuth, aiRateLimiter, evaluateInterview);
router.get('/history', isAuth, getInterviewHistory);
router.get('/:id', isAuth, getInterviewById);

module.exports = router;
