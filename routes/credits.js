const express = require('express');
const router = express.Router();
const { Op } = require('sequelize');
const { FeatureUsage } = require('../models/FeatureUsage');
const User = require('../models/User');
const PaymentOrder = require('../models/PaymentOrder');
const { protect } = require('../middleware/auth');
const { FEATURES } = require('../middleware/featureAccess');
const crypto = require('crypto'); // 用于生成签名
const { v4: uuidv4 } = require('uuid');

// 确保全局变量存在 - 用于存储图像智能消除任务信息
if (!global.imageRemovalTasks) {
  global.imageRemovalTasks = {};
}

// 确保全局变量存在 - 用于存储场景图生成任务信息
if (!global.sceneGeneratorTasks) {
  global.sceneGeneratorTasks = {};
}

// 确保全局变量存在 - 用于存储图像上色任务信息
if (!global.imageColorizationTasks) {
  global.imageColorizationTasks = {};
}

// 确保全局变量存在 - 用于存储局部重绘任务信息
if (!global.localRedrawTasks) {
  global.localRedrawTasks = {};
}

// 确保全局变量存在 - 用于存储全局风格化任务信息
if (!global.globalStyleTasks) {
  global.globalStyleTasks = {};
}

// 确保全局变量存在 - 用于存储垫图任务信息
if (!global.diantuTasks) {
  global.diantuTasks = {};
}

// 确保全局变量存在 - 用于存储模特换肤任务信息
if (!global.modelSkinChangerTasks) {
  global.modelSkinChangerTasks = {};
}

// 确保全局变量存在 - 用于存储模特试衣任务信息
if (!global.clothingSimulationTasks) {
  global.clothingSimulationTasks = {};
}

// 确保全局变量存在 - 用于存储智能服饰分割任务信息
if (!global.clothingSegmentationTasks) {
  global.clothingSegmentationTasks = {};
}

// 确保全局变量存在 - 用于存储智能虚拟模特试穿任务信息
if (!global.virtualModelVtonTasks) {
  global.virtualModelVtonTasks = {};
}

// 确保全局变量存在 - 用于存储鞋靴虚拟试穿任务信息
if (!global.virtualShoeModelTasks) {
  global.virtualShoeModelTasks = {};
}

// 确保全局变量存在 - 用于存储文生图片任务信息
if (!global.textToImageTasks) {
  global.textToImageTasks = {};
}

// 确保全局变量存在 - 用于存储指令编辑任务信息
if (!global.imageEditTasks) {
  global.imageEditTasks = {};
}

// 确保全局变量存在 - 用于存储文生视频任务信息
if (!global.textToVideoTasks) {
  global.textToVideoTasks = {};
}

const db = require('../config/db');
const logger = require('../utils/logger');
const axios = require('axios'); // 添加axios用于直接HTTP请求
// 正确引入支付宝SDK v3.2.0版本
const AlipaySdk = require('alipay-sdk').default;
const AlipayFormData = require('alipay-sdk/lib/form').default;
// 引入支付宝API相关类 - 使用官方SDK中的类

// 修改支付宝SDK引入方式 - 直接使用官方SDK的原始类
const { 
  default: AlipayClient, 
  AlipayTradeQueryResponse, 
  WebAlipayTradeQueryResponse 
} = require('alipay-sdk/lib/alipay');

// 确保使用正确的原始API
const AlipayApi = require('alipay-sdk/lib/alipay').default;

// 日志调试支付宝SDK版本
logger.info('AlipaySdk version:', { version: require('alipay-sdk/package.json').version });
// 下面的配置会在确定当前环境后再次记录

// 支付宝支付配置
const isSandbox = false; // 使用正式环境
const gateway = isSandbox
  ? 'https://openapi-sandbox.dl.alipaydev.com/gateway.do'
  : 'https://openapi.alipay.com/gateway.do';

// 针对不同环境的APPID配置——沙箱默认提供官方示例APPID，避免出现 invalid-app-id
const sandboxAppId = process.env.ALIPAY_SANDBOX_APP_ID || '2021000148690414';
const sandboxPrivateKey = process.env.ALIPAY_SANDBOX_PRIVATE_KEY || '';
const sandboxAlipayPublicKey = process.env.ALIPAY_SANDBOX_ALIPAY_PUBLIC_KEY || '';

const productionAppId = process.env.ALIPAY_APP_ID || process.env.ALIPAY_PROD_APP_ID || '';
const productionPrivateKey = process.env.ALIPAY_PRIVATE_KEY || process.env.ALIPAY_PROD_PRIVATE_KEY || '';
const productionAlipayPublicKey = process.env.ALIPAY_PUBLIC_KEY || process.env.ALIPAY_PROD_ALIPAY_PUBLIC_KEY || '';

const currentAppId = isSandbox ? sandboxAppId : productionAppId;
const currentPrivateKey = isSandbox ? (sandboxPrivateKey || productionPrivateKey) : productionPrivateKey;
const currentAlipayPublicKey = isSandbox ? (sandboxAlipayPublicKey || productionAlipayPublicKey) : productionAlipayPublicKey;

if (!currentAppId) {
  logger.warn('支付宝APPID未配置，请在.env中设置 ALIPAY_SANDBOX_APP_ID 或 ALIPAY_APP_ID');
}
if (!currentPrivateKey) {
  logger.warn('支付宝私钥未配置，请在.env中设置 ALIPAY_SANDBOX_PRIVATE_KEY 或 ALIPAY_PRIVATE_KEY');
}
if (!currentAlipayPublicKey) {
  logger.warn('支付宝公钥未配置，请在.env中设置 ALIPAY_SANDBOX_ALIPAY_PUBLIC_KEY 或 ALIPAY_PUBLIC_KEY');
}

logger.info('支付宝SDK配置:', { 
  environment: isSandbox ? 'sandbox' : 'production',
  appId: currentAppId,
  privateKeyLength: currentPrivateKey ? currentPrivateKey.length : 0,
  publicKeyLength: currentAlipayPublicKey ? currentAlipayPublicKey.length : 0,
  signType: 'RSA2'
});

// 支付宝支付配置 - 使用3.x版本的初始化方式
const alipaySdk = new AlipaySdk({
    appId: currentAppId,
    privateKey: currentPrivateKey,
    signType: 'RSA2',
    alipayPublicKey: currentAlipayPublicKey,
    gateway: gateway,
    timeout: 30000, // 增加超时时间到30秒
    camelcase: true
});

// 创建直接访问API的客户端实例 - 按照CSDN文章方式初始化
// 这个是文档提到的标准做法
const directAlipayClient = new AlipayClient({
    appId: currentAppId,
    privateKey: currentPrivateKey,
    alipayPublicKey: currentAlipayPublicKey, 
    gateway: gateway,
    timeout: 60000, // 设置更长的超时时间
    charset: 'UTF-8',
    version: '1.0',
    signType: 'RSA2'
});

/**
 * @route   GET /api/credits
 * @desc    获取当前用户积分和使用情况
 * @access  私有
 */
router.get('/', protect, async (req, res) => {
  try {
    const userId = req.user.id;
    
    // 获取用户信息
    const user = await User.findByPk(userId, {
      attributes: ['id', 'username', 'credits', 'lastRechargeTime']
    });
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: '用户不存在'
      });
    }
    
    // 获取当天日期
    const today = new Date().toISOString().split('T')[0];
    
    // 获取用户所有功能的使用情况
    const usages = await FeatureUsage.findAll({
      where: { userId }
    });
    
    // 按功能整理使用情况
    const featureUsages = {};
    Object.keys(FEATURES).forEach(featureName => {
      const usage = usages.find(u => u.featureName === featureName);
      const config = FEATURES[featureName];
      
      // 计算剩余免费次数 - 不再考虑resetDate，直接根据总使用次数计算
      let remainingFreeUsage = config.freeUsage;
      if (usage) {
        remainingFreeUsage = Math.max(0, config.freeUsage - usage.usageCount);
      }
      
      featureUsages[featureName] = {
        name: featureName,
        creditCost: config.creditCost,
        freeUsageLimit: config.freeUsage,
        remainingFreeUsage: remainingFreeUsage,
        lastUsed: usage ? usage.lastUsedAt : null
      };
    });
    
    // 返回用户积分和使用情况
    res.json({
      success: true,
      data: {
        user: {
          id: user.id,
          username: user.username,
          credits: user.credits,
          lastRechargeTime: user.lastRechargeTime
        },
        featureUsages
      }
    });
  } catch (error) {
    console.error('获取积分信息错误:', error);
    res.status(500).json({
      success: false,
      message: '服务器错误，获取积分信息失败',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

/**
 * @route   POST /api/credits/recharge
 * @desc    为用户充值积分
 * @access  私有
 */
router.post('/recharge', protect, async (req, res) => {
  const { amount, paymentMethod, transactionId } = req.body;
  const userId = req.user.id;
  
  // 验证充值金额
  if (!amount || isNaN(amount) || amount <= 0) {
    return res.status(400).json({
      success: false,
      message: '请输入有效的充值金额'
    });
  }
  
  try {
    // 在实际应用中，这里应该调用支付API进行实际扣款
    // 为演示目的，我们假设支付已成功
    
    // 更新用户积分
    const user = await User.findByPk(userId);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: '用户不存在'
      });
    }
    
    // 更新积分和充值时间
    user.credits += parseInt(amount);
    user.lastRechargeTime = new Date();
    await user.save();
    
    // 返回更新后的积分信息
    res.json({
      success: true,
      message: '积分充值成功',
      data: {
        credits: user.credits,
        rechargeAmount: amount,
        lastRechargeTime: user.lastRechargeTime
      }
    });
  } catch (error) {
    console.error('积分充值错误:', error);
    res.status(500).json({
      success: false,
      message: '服务器错误，积分充值失败',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

/**
 * @route   GET /api/credits/pricing
 * @desc    获取所有功能的价格信息
 * @access  公开
 */
router.get('/pricing', (req, res) => {
  // 创建价格列表
  const pricing = Object.keys(FEATURES).map(featureName => {
    const feature = FEATURES[featureName];
    return {
      name: featureName,
      creditCost: feature.creditCost,
      freeUsage: feature.freeUsage
    };
  });
  
  res.json({
    success: true,
    data: {
      pricing
    }
  });
});

/**
 * 检查是否为开发者账号(lilili1119)的中间件
 */
const checkDeveloper = async (req, res, next) => {
  try {
    const user = await User.findByPk(req.user.id, {
      attributes: ['username']
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: '用户不存在'
      });
    }

    // 只允许lilili1119用户访问开发者功能
    if (user.username !== 'lilili1119') {
      return res.status(403).json({
        success: false,
        message: '无访问权限'
      });
    }

    next();
  } catch (error) {
    console.error('检查开发者权限错误:', error);
    res.status(500).json({
      success: false,
      message: '服务器错误',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

/**
 * @route   POST /api/credits/dev/set-credits
 * @desc    开发者模式 - 设置用户积分
 * @access  私有 (仅开发者账号)
 */
router.post('/dev/set-credits', protect, checkDeveloper, async (req, res) => {
  const { amount } = req.body;
  const userId = req.user.id;
  
  // 验证积分金额
  if (amount === undefined || isNaN(amount)) {
    return res.status(400).json({
      success: false,
      message: '请输入有效的积分数量'
    });
  }
  
  try {
    // 更新用户积分
    const user = await User.findByPk(userId);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: '用户不存在'
      });
    }
    
    // 设置积分
    user.credits = parseInt(amount);
    await user.save();
    
    // 返回更新后的积分信息
    res.json({
      success: true,
      message: '积分设置成功',
      data: {
        credits: user.credits
      }
    });
  } catch (error) {
    console.error('开发者模式设置积分错误:', error);
    res.status(500).json({
      success: false,
      message: '服务器错误，积分设置失败',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

/**
 * @route   POST /api/credits/dev/reset-usage
 * @desc    开发者模式 - 重置功能使用次数
 * @access  私有 (仅开发者账号)
 */
router.post('/dev/reset-usage', protect, checkDeveloper, async (req, res) => {
  const { featureName } = req.body;
  const userId = req.user.id;
  
  try {
    // 如果是重置所有功能
    if (featureName === 'all') {
      // 重置该用户的所有功能使用记录
      await FeatureUsage.destroy({
        where: { userId }
      });
      
      return res.json({
        success: true,
        message: '已重置所有功能的使用次数'
      });
    }
    
    // 验证功能是否存在
    if (!FEATURES[featureName]) {
      return res.status(400).json({
        success: false,
        message: '无效的功能名称'
      });
    }
    
    // 删除特定功能的使用记录
    await FeatureUsage.destroy({
      where: {
        userId,
        featureName
      }
    });
    
    res.json({
      success: true,
      message: `已重置 ${featureName} 的使用次数`
    });
  } catch (error) {
    console.error('开发者模式重置功能使用次数错误:', error);
    res.status(500).json({
      success: false,
      message: '服务器错误，重置功能使用次数失败',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

/**
 * @route   POST /api/credits/deduct-clothing-simulation
 * @desc    模拟试衣生成成功后按图片数量扣除积分
 * @access  私有
 * 说明：
 * - 模拟试衣：生成成功后立即按生成的图片数量扣除积分（每张11积分）
 * - 如生成1张扣除11积分，生成2张扣除22积分，生成3张扣除33积分，生成4张扣除44积分
 */
router.post('/deduct-clothing-simulation', protect, async (req, res) => {
  try {
    const { taskId, imageCount } = req.body;
    const userId = req.user.id;
    const featureName = 'clothing-simulation';
    
    if (!taskId || typeof imageCount !== 'number' || imageCount < 1) {
      return res.status(400).json({
        success: false,
        message: '缺少有效的任务ID或图片数量'
      });
    }

    const featureConfig = FEATURES[featureName];
    if (!featureConfig) {
      return res.status(400).json({
        success: false,
        message: '模拟试衣功能未配置'
      });
    }

    // 查找用户的模拟试衣使用记录
    const usage = await FeatureUsage.findOne({
      where: { userId, featureName }
    });

    if (!usage || !usage.details) {
      return res.status(404).json({
        success: false,
        message: '未找到该任务对应的使用记录'
      });
    }

    let details;
    try {
      details = JSON.parse(usage.details || '{}');
    } catch (error) {
      console.error('解析模拟试衣详情失败:', error);
      details = {};
    }
    
    const tasks = details.tasks || [];
    const task = tasks.find(t => t.taskId === taskId);

    if (!task) {
      return res.status(404).json({
        success: false,
        message: '未找到对应的任务记录'
      });
    }

    // 检查是否已经扣除过积分
    if (task.creditCost && task.creditCost > 0) {
      console.log(`[模拟试衣] 任务${taskId}已扣除过积分（${task.creditCost}积分），跳过重复扣除`);
      return res.json({
        success: true,
        message: '积分已扣除',
        creditCost: task.creditCost,
        imageCount: task.imageCount || imageCount
      });
    }

    // 计算积分（每张11积分）
    const perImageCredit = 11;
    
    // 🔧 修复：判断是否是首次使用
    // 判断逻辑：
    // 1. 优先使用任务记录中的isFirstTime标记（最可靠）
    // 2. 如果任务记录中没有isFirstTime，则检查usageCount是否 <= freeUsage（1）
    // 3. 如果usageCount === 0，说明这是真正的首次使用（任务创建时还没有增加使用次数）
    let isFirstTime = false;
    if (task.isFirstTime !== undefined) {
      // 使用任务记录中保存的isFirstTime标记
      isFirstTime = task.isFirstTime === true;
      console.log(`[模拟试衣] 使用任务记录中的isFirstTime标记: ${isFirstTime}`);
    } else {
      // 如果没有isFirstTime标记，使用usageCount判断
      isFirstTime = usage.usageCount <= featureConfig.freeUsage;
      console.log(`[模拟试衣] 使用usageCount判断: usageCount=${usage.usageCount}, freeUsage=${featureConfig.freeUsage}, isFirstTime=${isFirstTime}`);
    }
    
    console.log(`[模拟试衣] 最终判断: isFirstTime=${isFirstTime}, task.isFree=${task.isFree}, task.isFirstTime=${task.isFirstTime}, imageCount=${imageCount}`);
    const freeModelCount = 2; // 首次免费2个模特
    
    let creditCost = 0;
    let finalCreditCost = 0;
    
    if (isFirstTime) {
      // 首次使用：前2张免费，超出部分按每张11积分计费
      if (imageCount > freeModelCount) {
        const extraModelCount = imageCount - freeModelCount;
        creditCost = extraModelCount * perImageCredit;
        finalCreditCost = creditCost; // 超出部分需要付费
        console.log(`[模拟试衣] 首次使用，生成${imageCount}张，前${freeModelCount}张免费，超出${extraModelCount}张需要${creditCost}积分`);
      } else {
        // 2张以内，完全免费
        creditCost = 0;
        finalCreditCost = 0;
        console.log(`[模拟试衣] 首次使用，生成${imageCount}张，完全免费`);
      }
    } else {
      // 非首次使用：按生成的图片数量全额计费
      creditCost = perImageCredit * imageCount;
      finalCreditCost = creditCost;
      console.log(`[模拟试衣] 非首次使用，生成${imageCount}张，需要${creditCost}积分`);
    }
    
    const isFree = finalCreditCost === 0;

    console.log(`[模拟试衣] 积分计算完成: isFirstTime=${isFirstTime}, imageCount=${imageCount}, finalCreditCost=${finalCreditCost}, isFree=${isFree}`);

    // 🔧 修复：无论是否免费，都要检查并扣除积分（如果finalCreditCost > 0）
    if (finalCreditCost > 0) {
      // 检查用户积分是否足够
      const user = await User.findByPk(userId);
      if (!user) {
        return res.status(404).json({
          success: false,
          message: '用户不存在'
        });
      }

      console.log(`[模拟试衣] 准备扣除积分: 当前积分=${user.credits}, 需要扣除=${finalCreditCost}`);

      if (user.credits < finalCreditCost) {
        return res.status(400).json({
          success: false,
          message: `积分不足，生成${imageCount}张图片需要${finalCreditCost}积分（${imageCount}张×每张${perImageCredit}积分），您当前只有${user.credits}积分`,
          requiredCredits: finalCreditCost,
          currentCredits: user.credits
        });
      }

      // 扣除积分
      const creditsBefore = user.credits;
      user.credits -= finalCreditCost;
      await user.save();
      console.log(`[模拟试衣] ✅ 积分扣除成功: 扣除前=${creditsBefore}, 扣除=${finalCreditCost}, 扣除后=${user.credits}`);

      // 更新使用记录的积分消耗
      usage.credits = (usage.credits || 0) + finalCreditCost;
    } else {
      console.log(`[模拟试衣] 本次完全免费，无需扣除积分`);
    }

    // 更新任务记录
    task.creditCost = finalCreditCost;
    task.imageCount = imageCount;
    task.isFree = isFree; // isFree表示本次是否完全免费（首次使用且2张以内）
    task.status = 'completed';
    
    // 更新使用记录
    // 🔧 修复：首次使用时，如果使用次数还是0，则增加到1
    // 注意：如果是在track-usage时已经增加了使用次数，这里就不需要再增加了
    // 但为了确保使用次数正确，如果usageCount还是0，则设置为1
    if (isFirstTime && usage.usageCount === 0) {
      usage.usageCount = 1;
      console.log(`[模拟试衣] 首次使用，更新使用次数为1`);
    } else if (isFirstTime && usage.usageCount === 1) {
      // 如果已经是1，说明在track-usage时已经增加了，这里不需要再增加
      console.log(`[模拟试衣] 首次使用，使用次数已经是1，无需再次增加`);
    }
    details.tasks = tasks;
    usage.details = JSON.stringify(details);
    await usage.save();

    if (isFirstTime && imageCount > freeModelCount) {
      console.log(`[模拟试衣] ✅ 任务${taskId}生成成功，首次使用，生成${imageCount}张，前${freeModelCount}张免费，超出${imageCount - freeModelCount}张扣除${finalCreditCost}积分`);
    } else if (isFree) {
      console.log(`[模拟试衣] ✅ 任务${taskId}生成成功，首次使用，生成${imageCount}张，完全免费`);
    } else {
      console.log(`[模拟试衣] ✅ 任务${taskId}生成成功，已扣除${finalCreditCost}积分（${imageCount}张×每张${perImageCredit}积分）`);
    }

    return res.json({
      success: true,
      message: isFree ? '生成成功（本次免费）' : `已扣除${finalCreditCost}积分`,
      creditCost: finalCreditCost,
      imageCount: imageCount,
      isFree: isFree,
      remainingCredits: isFree ? undefined : (await User.findByPk(userId)).credits
    });
  } catch (error) {
    console.error('[模拟试衣] 扣除积分时出错:', error);
    return res.status(500).json({
      success: false,
      message: '扣除积分失败',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

/**
 * @route   POST /api/credits/track-usage
 * @desc    记录功能使用情况（用于编辑器功能）
 * @access  私有
 * 说明：
 * - 场景图生成：根据本次选择的图片数量按「每张6积分」规则预先校验积分
 * - 模特换肤：根据本次选择的图片数量按「每张11积分」规则预先校验积分
 */
router.post('/track-usage', protect, async (req, res) => {
  const { action, featureName, imageCount } = req.body;
  const userId = req.user.id;
  
  // 验证功能名称
  if (!featureName || !FEATURES[featureName]) {
    return res.status(400).json({
      success: false,
      message: '无效的功能名称'
    });
  }

  try {
    // 获取功能配置
    const featureConfig = FEATURES[featureName];
    
    // 获取当天日期，仅用于记录
    const today = new Date().toISOString().split('T')[0];
    
    // 查找或创建该用户对该功能的使用记录
    let [usage, created] = await FeatureUsage.findOrCreate({
      where: {
        userId,
        featureName
      },
      defaults: {
        usageCount: 0,
        lastUsedAt: new Date(),
        resetDate: today
      }
    });

    // 如果是仅查看页面(page_view)不计入使用次数
    const isPageView = action === 'page_view';
    
    if (isPageView) {
      // 页面访问不扣费，只返回当前状态
      return res.json({
        success: true,
        data: {
          featureName,
          usageType: 'page_view',
          creditCost: 0,
          remainingFreeUsage: Math.max(0, featureConfig.freeUsage - usage.usageCount),
          freeUsageLimit: featureConfig.freeUsage,
          freeUsageUsed: usage.usageCount
        }
      });
    }

    // 计算积分消耗（使用与统一中间件相同的逻辑）
    let creditCost = 0;
    const isSceneGenerator = featureName === 'scene-generator';
    const isModelSkinChanger = featureName === 'model-skin-changer';
    const isMarketingImages = featureName === 'marketing-images';
    const isClothingSimulation = featureName === 'clothing-simulation';

    if (isSceneGenerator || isModelSkinChanger || isMarketingImages) {
      // 场景图生成 / 模特换肤 / AI营销图：根据本次选择的图片数量按「每张X积分」规则计算
      const perImageCredit = typeof featureConfig.creditCost === 'number'
        ? featureConfig.creditCost
        : featureConfig.creditCost(req.body);
      const requestedImageCount = Math.max(1, parseInt(imageCount, 10) || 1);
      creditCost = perImageCredit * requestedImageCount;
      console.log(`[${featureName}] 计算本次任务所需积分: 每张${perImageCredit}积分 × ${requestedImageCount}张 = ${creditCost}积分`);
      // 将本次请求的图片数量存到req.body中，后续保存任务详情时使用
      if (isSceneGenerator) {
        req.body._sceneRequestedImageCount = requestedImageCount;
      } else if (isModelSkinChanger) {
        req.body._modelSkinRequestedImageCount = requestedImageCount;
      } else if (isMarketingImages) {
        req.body._marketingRequestedImageCount = requestedImageCount;
      }
    } else if (isClothingSimulation) {
      // 🔧 修改：模拟试衣生成时不预扣积分，生成成功后按生成的图片数量一次性扣除（每张11积分）
      // 🔧 新增：首次免费试用只能生成2张，超出部分需要额外计费
      // 🔧 新增：非首次使用时，在提交任务时检查积分余额
      const modelCount = Math.max(1, parseInt(req.body.modelCount, 10) || 1);
      const isFirstTime = usage.usageCount < featureConfig.freeUsage;
      const freeModelCount = 2; // 首次免费2个模特
      const perModelCredit = 11; // 每张11积分
      
      // 检查用户积分是否足够
      const user = await User.findByPk(userId);
      if (!user) {
        return res.status(404).json({
          success: false,
          message: '用户不存在'
        });
      }
      
      if (isFirstTime && modelCount > freeModelCount) {
        // 首次使用且模特数量>2，计算超出部分需要的积分
        const extraModelCount = modelCount - freeModelCount;
        const requiredCredits = extraModelCount * perModelCredit;
        
        if (user.credits < requiredCredits) {
          return res.status(400).json({
            success: false,
            message: '您的积分不足，首次可免费试用选择两个模特，超出部分需要额外计费',
            data: {
              modelCount: modelCount,
              freeModelCount: freeModelCount,
              extraModelCount: extraModelCount,
              requiredCredits: requiredCredits,
              currentCredits: user.credits
            }
          });
        }
      } else if (!isFirstTime) {
        // 🔧 新增：非首次使用，检查全部模特数量的积分
        const requiredCredits = modelCount * perModelCredit;
        
        if (user.credits < requiredCredits) {
          return res.status(400).json({
            success: false,
            message: '您的积分不足',
            data: {
              modelCount: modelCount,
              requiredCredits: requiredCredits,
              currentCredits: user.credits,
              perModelCredit: perModelCredit
            }
          });
        }
      }
      
      creditCost = 0; // 生成时不预扣积分，生成成功后按实际生成的图片数量扣除
      console.log(`[${featureName}] 模拟试衣生成时不预扣积分，将在生成成功后按生成的图片数量一次性扣除（每张11积分），选择的模特数量: ${modelCount}`);
    } else if (typeof featureConfig.creditCost === 'function') {
      creditCost = featureConfig.creditCost(req.body);
    } else {
      creditCost = featureConfig.creditCost;
    }

    // 检查是否在免费使用次数内
    // 🔧 修复：对于模拟试衣，如果首次使用且模特数量>2，usageType应该是'paid'（因为超出部分需要付费）
    let usageType = 'free';
    let finalCreditCost = 0;
    
    // 🔧 修复：对于模拟试衣，需要特殊处理usageType
    if (isClothingSimulation) {
      const modelCount = Math.max(1, parseInt(req.body.modelCount, 10) || 1);
      const isFirstTimeInTrack = usage.usageCount < featureConfig.freeUsage;
      const freeModelCount = 2;
      
      if (isFirstTimeInTrack && modelCount > freeModelCount) {
        // 首次使用且模特数量>2，超出部分需要付费，所以usageType应该是'paid'
        usageType = 'paid';
        console.log(`[模拟试衣] track-usage: 首次使用但模特数量>2，usageType设置为'paid'`);
      } else if (isFirstTimeInTrack && modelCount <= freeModelCount) {
        // 首次使用且模特数量<=2，完全免费
        usageType = 'free';
        console.log(`[模拟试衣] track-usage: 首次使用且模特数量<=2，usageType设置为'free'`);
      } else if (!isFirstTimeInTrack) {
        // 非首次使用，需要付费
        usageType = 'paid';
        console.log(`[模拟试衣] track-usage: 非首次使用，usageType设置为'paid'`);
      }
    }
    
    if (usage.usageCount >= featureConfig.freeUsage) {
      // 超过免费次数，检查用户积分
      const user = await User.findByPk(userId);
      
      if (user.credits < creditCost) {
        // 场景图 / 模特换肤 / AI营销图：返回更明确的提示，包含图片数量和单价
        if (isSceneGenerator || isModelSkinChanger || isMarketingImages) {
          const perImageCredit = typeof featureConfig.creditCost === 'number'
            ? featureConfig.creditCost
            : featureConfig.creditCost(req.body);
          const requestedImageCount = Math.max(
            1,
            parseInt(
              (isSceneGenerator
                ? req.body._sceneRequestedImageCount
                : isModelSkinChanger
                  ? req.body._modelSkinRequestedImageCount
                  : req.body._marketingRequestedImageCount) || imageCount,
              10
            ) || 1
          );

          let featureLabel = '图片';
          let featureKey = featureName;
          if (isSceneGenerator) {
            featureLabel = '场景图';
            featureKey = 'scene-generator';
          } else if (isModelSkinChanger) {
            featureLabel = '模特换肤';
            featureKey = 'model-skin-changer';
          } else if (isMarketingImages) {
            featureLabel = 'AI营销图';
            featureKey = 'marketing-images';
          }

          return res.status(402).json({
            success: false,
            message: `积分不足，本次生成${requestedImageCount}张${featureLabel}需要${creditCost}积分（${requestedImageCount}张×每张${perImageCredit}积分），您当前只有${user.credits}积分。`,
            data: {
              feature: featureKey,
              requiredCredits: creditCost,
              perImageCredit,
              imageCount: requestedImageCount,
              currentCredits: user.credits,
              freeUsageLimit: featureConfig.freeUsage,
              freeUsageUsed: usage.usageCount
            }
          });
        }

        return res.status(402).json({
          success: false,
          message: '您的免费试用次数已用完，积分不足',
          data: {
            requiredCredits: creditCost,
            currentCredits: user.credits,
            freeUsageLimit: featureConfig.freeUsage,
            freeUsageUsed: usage.usageCount
          }
        });
      }
      
      // 扣除积分
      user.credits -= creditCost;
      await user.save();
      
      usageType = 'paid';
      finalCreditCost = creditCost;
      
      console.log(`用户ID ${userId} 使用 ${featureName} 功能，扣除 ${creditCost} 积分，剩余 ${user.credits} 积分`);
    } else {
      console.log(`用户ID ${userId} 使用 ${featureName} 功能的免费次数 ${usage.usageCount + 1}/${featureConfig.freeUsage}`);
    }
    
    // 🔧 修复：对于模拟试衣，在增加usageCount之前判断是否是首次使用
    // 这样可以在任务记录中正确保存isFirstTime标记
    let taskIsFirstTime = false;
    if (isClothingSimulation) {
      // 模拟试衣：在增加usageCount之前判断是否是首次使用
      taskIsFirstTime = usage.usageCount < featureConfig.freeUsage;
      console.log(`[模拟试衣] track-usage: 判断isFirstTime=${taskIsFirstTime}, usageCount=${usage.usageCount}, freeUsage=${featureConfig.freeUsage}`);
    }
    
    // 更新使用次数
    usage.usageCount += 1;
    usage.lastUsedAt = new Date();
    await usage.save();

      // 保存任务详情到数据库
    try {
      const details = JSON.parse(usage.details || '{}');
      const tasks = details.tasks || [];
      
      // 生成或使用传入的任务ID
      const taskId = req.body.taskId || `${featureName}-${Date.now()}-${Math.random().toString(36).substring(2, 10)}`;
      
      // 检查任务是否已存在，避免重复添加
      const taskExists = tasks.some(t => t.taskId === taskId);
      if (taskExists) {
        console.log(`任务ID=${taskId}已存在，跳过添加`);
      } else {
        // 计算本次任务的图片数量（场景图/模特换肤/AI营销图以图片数量计费，其他功能默认1）
        let taskImageCount = 1;
        if (isSceneGenerator) {
          const requestedImageCount = req.body._sceneRequestedImageCount || imageCount;
          taskImageCount = Math.max(1, parseInt(requestedImageCount, 10) || 1);
        } else if (isModelSkinChanger) {
          const requestedImageCount = req.body._modelSkinRequestedImageCount || imageCount;
          taskImageCount = Math.max(1, parseInt(requestedImageCount, 10) || 1);
        } else if (isMarketingImages) {
          const requestedImageCount = req.body._marketingRequestedImageCount || imageCount;
          taskImageCount = Math.max(1, parseInt(requestedImageCount, 10) || 1);
        } else if (isClothingSimulation) {
          // 🔧 新增：模拟试衣保存选择的模特数量
          const modelCount = Math.max(1, parseInt(req.body.modelCount, 10) || 1);
          taskImageCount = modelCount;
          console.log(`[模拟试衣] track-usage: 保存modelCount=${taskImageCount}, isFirstTime=${taskIsFirstTime}`);
        }
        
        tasks.push({
          taskId: taskId,
          creditCost: finalCreditCost,
          isFree: usageType === 'free',
          isFirstTime: taskIsFirstTime, // 🔧 新增：保存是否是首次使用的标记
          timestamp: new Date(),
          createdAt: new Date().toISOString(), // 添加创建时间戳，便于调试
          imageCount: taskImageCount // 场景图/模特换肤：记录本次选择的图片数量；模拟试衣：记录选择的模特数量
        });
        
        // 更新usage记录 - 更新details字段但不重复累加积分
        // 积分已在上面扣除，这里不需要再次累加
        usage.details = JSON.stringify({
          ...details,
          tasks: tasks
        });
        
        await usage.save();
        console.log(`任务详情已保存: 功能=${featureName}, 任务ID=${taskId}, 积分=${finalCreditCost}, 是否免费=${usageType === 'free'}`);
      }
      
      // 保存任务详情到全局变量（为了兼容现有逻辑）
      const taskInfo = {
        userId: userId,
        taskId: taskId, // 显式保存任务ID
        creditCost: finalCreditCost,
        hasChargedCredits: usageType === 'paid',
        isFree: usageType === 'free',
        timestamp: new Date(),
        imageCount: (isSceneGenerator
          ? (req.body._sceneRequestedImageCount || Math.max(1, parseInt(imageCount, 10) || 1))
          : isModelSkinChanger
            ? (req.body._modelSkinRequestedImageCount || Math.max(1, parseInt(imageCount, 10) || 1))
            : isMarketingImages
              ? (req.body._marketingRequestedImageCount || Math.max(1, parseInt(imageCount, 10) || 1))
              : 1)
      };

      // 根据功能类型保存到对应的全局变量
      switch (featureName) {
        case 'scene-generator':
          if (!global.sceneGeneratorTasks) global.sceneGeneratorTasks = {};
          global.sceneGeneratorTasks[taskId] = taskInfo;
          break;
        case 'model-skin-changer':
          if (!global.modelSkinChangerTasks) global.modelSkinChangerTasks = {};
          global.modelSkinChangerTasks[taskId] = taskInfo;
          break;
        case 'marketing-images':
          if (!global.marketingImagesTasks) global.marketingImagesTasks = {};
          global.marketingImagesTasks[taskId] = taskInfo;
          break;
        case 'image-removal':
          if (!global.imageRemovalTasks) global.imageRemovalTasks = {};
          global.imageRemovalTasks[taskId] = taskInfo;
          break;
        case 'marketing-images':
          if (!global.marketingImagesTasks) global.marketingImagesTasks = {};
          global.marketingImagesTasks[taskId] = taskInfo;
          break;
        case 'translate':
          if (!global.translateTasks) global.translateTasks = {};
          global.translateTasks[taskId] = taskInfo;
          break;
        // 可以根据需要添加更多功能
      }
      
      // 返回结果
      res.json({
        success: true,
        data: {
          featureName,
          usageType,
          creditCost: finalCreditCost,
          isFree: usageType === 'free',
          remainingFreeUsage: Math.max(0, featureConfig.freeUsage - usage.usageCount),
          freeUsageLimit: featureConfig.freeUsage,
          freeUsageUsed: usage.usageCount,
          taskId: taskId
        }
      });
    } catch (e) {
      console.error('保存任务详情失败:', e);
      res.status(500).json({
        success: false,
        message: '服务器错误，无法保存任务详情'
      });
    }
  } catch (error) {
    console.error(`功能 ${featureName} 使用记录处理错误:`, error);
    res.status(500).json({
      success: false,
      message: '服务器错误，无法验证功能访问权限'
    });
  }
});

/**
 * @route   POST /api/credits/scene-generator/image-count
 * @desc    根据生成的图片数量调整场景图生成的积分
 * @access  私有
 */
router.post('/scene-generator/image-count', protect, async (req, res) => {
  try {
    const { taskId, imageCount } = req.body;
    const userId = req.user.id;
    const featureName = 'scene-generator';
    
    if (!taskId || typeof imageCount !== 'number' || imageCount < 1) {
      return res.status(400).json({
        success: false,
        message: '缺少有效的任务ID或图片数量'
      });
    }

    const featureConfig = FEATURES[featureName];
    if (!featureConfig) {
      return res.status(400).json({
        success: false,
        message: '场景图生成功能未配置'
      });
    }

    // 查找用户的场景图生成使用记录
    const usage = await FeatureUsage.findOne({
      where: { userId, featureName }
    });

    if (!usage || !usage.details) {
      return res.status(404).json({
        success: false,
        message: '未找到该任务对应的使用记录'
      });
    }

    let details;
    try {
      details = JSON.parse(usage.details || '{}');
    } catch (error) {
      console.error('解析场景图生成详情失败:', error);
      details = {};
    }
    const tasks = details.tasks || [];
    const task = tasks.find(t => t.taskId === taskId);

    if (!task) {
      return res.status(404).json({
        success: false,
        message: '未找到对应的任务记录'
      });
    }

    const existingCount = task.imageCount || 1;
    if (imageCount <= existingCount) {
      task.imageCount = existingCount;
      details.tasks = tasks;
      usage.details = JSON.stringify(details);
      await usage.save();

      if (!global.sceneGeneratorTasks) global.sceneGeneratorTasks = {};
      if (!global.sceneGeneratorTasks[taskId]) {
        global.sceneGeneratorTasks[taskId] = { userId, taskId };
      }
      global.sceneGeneratorTasks[taskId].imageCount = existingCount;

      return res.json({
        success: true,
        data: {
          imageCount: existingCount,
          additionalCost: 0
        }
      });
    }

    // 如果本次任务属于免费使用，不扣费，仅记录数量
    if (task.isFree) {
      task.imageCount = imageCount;
      details.tasks = tasks;
      usage.details = JSON.stringify(details);
      await usage.save();

      if (!global.sceneGeneratorTasks) global.sceneGeneratorTasks = {};
      if (!global.sceneGeneratorTasks[taskId]) {
        global.sceneGeneratorTasks[taskId] = { userId, taskId };
      }
      global.sceneGeneratorTasks[taskId].imageCount = imageCount;

      return res.json({
        success: true,
        data: {
          imageCount,
          additionalCost: 0
        }
      });
    }

    const additionalCount = imageCount - existingCount;
    const perImageCredit = typeof featureConfig.creditCost === 'number'
      ? featureConfig.creditCost
      : featureConfig.creditCost({});
    const additionalCost = additionalCount * perImageCredit;

    const user = await User.findByPk(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: '用户不存在'
      });
    }

    if (user.credits < additionalCost) {
      return res.status(402).json({
        success: false,
        message: '积分不足，无法保存全部生成的图片',
        data: {
          requiredCredits: additionalCost,
          currentCredits: user.credits,
          additionalImages: additionalCount
        }
      });
    }

    user.credits -= additionalCost;
    await user.save();

    task.creditCost = (task.creditCost || 0) + additionalCost;
    task.standardCreditCost = task.creditCost;
    task.imageCount = imageCount;
    details.tasks = tasks;
    usage.details = JSON.stringify(details);
    await usage.save();

    if (!global.sceneGeneratorTasks) global.sceneGeneratorTasks = {};
    if (!global.sceneGeneratorTasks[taskId]) {
      global.sceneGeneratorTasks[taskId] = { userId, taskId };
    }
    const globalTask = global.sceneGeneratorTasks[taskId];
    globalTask.creditCost = (globalTask.creditCost || 0) + additionalCost;
    globalTask.imageCount = imageCount;
    globalTask.updatedAt = new Date();

    res.json({
      success: true,
      data: {
        imageCount,
        additionalCost
      }
    });
  } catch (error) {
    console.error('更新场景图生成图片数量失败:', error);
    res.status(500).json({
      success: false,
      message: '服务器错误，无法更新图片数量',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

/**
 * 计算用户积分消费的正确总值
 * @param {Array} tasks 所有任务记录
 * @param {Array} refunds 所有退款记录
 * @returns {Number} 正确的积分消费总值
 */
/**
 * 计算正确的总积分消费
 * 此函数是计算积分消费的唯一标准方法
 * @param {Array} tasks 任务记录数组
 * @param {Array} refunds 退款记录数组
 * @returns {Number} 计算出的总积分消费
 */
function calculateCorrectTotalCredits(tasks, refunds = []) {
  // 如果没有任务记录，返回0
  if (!tasks || !tasks.length) return 0;
  
  console.log(`开始计算总积分消费，任务数量: ${tasks.length}, 退款数量: ${refunds.length}`);
  
  // 创建一个Map来存储每个任务ID的积分消费
  const taskCreditsMap = new Map();
  
  // 创建一个Set来跟踪已处理的任务ID
  const processedTaskIds = new Set();
  
  // 创建一个Set来跟踪免费任务ID
  const freeTaskIds = new Set();
  
  // 遍历所有任务，记录积分消费
  for (const task of tasks) {
    // 跳过没有任务ID的记录
    if (!task.taskId) {
      console.log(`跳过没有任务ID的记录`);
      continue;
    }
    
    // 如果已处理过此任务ID，跳过
    if (processedTaskIds.has(task.taskId)) {
      console.log(`跳过重复任务ID: ${task.taskId}`);
      continue;
    }
    
    // 标记此任务ID已处理
    processedTaskIds.add(task.taskId);
    
    // 跳过免费任务
    if (task.isFree) {
      console.log(`跳过免费任务: ${task.taskId}`);
      freeTaskIds.add(task.taskId);
      continue;
    }
    
    // 优先使用standardCreditCost字段（如果存在），否则使用creditCost
    const creditCost = task.standardCreditCost !== undefined ? 
      task.standardCreditCost : 
      (task.creditCost || 0);
    
    // 如果积分消费为0，跳过
    if (creditCost <= 0) {
      console.log(`跳过零积分任务: ${task.taskId}, 积分=${creditCost}`);
      continue;
    }
    
    // 记录任务的积分消费，如果已存在则使用最大值
    if (taskCreditsMap.has(task.taskId)) {
      const existingCost = taskCreditsMap.get(task.taskId);
      const newCost = Math.max(existingCost, creditCost);
      console.log(`更新任务积分: ${task.taskId}, 原积分=${existingCost}, 新积分=${creditCost}, 取最大值=${newCost}`);
      taskCreditsMap.set(task.taskId, newCost);
    } else {
      console.log(`添加任务积分: ${task.taskId}, 积分=${creditCost}`);
      taskCreditsMap.set(task.taskId, creditCost);
    }
  }
  
  // 处理退款记录，从总积分消费中减去退款的积分
  for (const refund of refunds) {
    if (refund.taskId && taskCreditsMap.has(refund.taskId)) {
      console.log(`移除已退款任务: ${refund.taskId}, 退还积分=${taskCreditsMap.get(refund.taskId)}`);
      taskCreditsMap.delete(refund.taskId);
    }
  }
  
  // 计算总积分消费
  let totalCredits = 0;
  for (const [taskId, creditCost] of taskCreditsMap.entries()) {
    console.log(`计入总积分: 任务ID=${taskId}, 积分=${creditCost}`);
    totalCredits += creditCost;
  }
  
  // 确保总积分消费为整数
  const roundedTotal = Math.round(totalCredits);
  console.log(`计算完成，原始总积分=${totalCredits}, 四舍五入后=${roundedTotal}`);
  return roundedTotal;
}

/**
 * 生成图表数据，确保总和为指定值
 * @param {Array} labels 日期标签数组
 * @param {Number} totalValue 总积分值
 * @param {Array} tasks 任务记录，用于按日期分配积分
 * @returns {Array} 生成的图表数据数组
 */
function generateChartData(labels, totalValue, tasks = null) {
  if (!labels || !labels.length) return [];
  
  // 创建一个与labels长度相同的数组，初始值为0
  const data = new Array(labels.length).fill(0);
  
  // 如果有任务记录，尝试根据任务日期分配积分
  if (tasks && tasks.length > 0 && totalValue > 0) {
    // 创建日期到索引的映射
    const dateToIndexMap = new Map();
    labels.forEach((label, index) => {
      dateToIndexMap.set(label, index);
    });
    
    // 按任务日期分配积分
    const tasksByDate = new Map();
    for (const task of tasks) {
      if (!task.timestamp || task.isFree) continue;
      
      const taskDate = new Date(task.timestamp);
      const dateKey = taskDate.toISOString().split('T')[0].substring(5); // 格式为MM-DD
      
      if (dateToIndexMap.has(dateKey)) {
        const creditCost = task.creditCost || 0;
        if (creditCost <= 0) continue;
        
        if (tasksByDate.has(dateKey)) {
          tasksByDate.set(dateKey, tasksByDate.get(dateKey) + creditCost);
        } else {
          tasksByDate.set(dateKey, creditCost);
        }
      }
    }
    
    // 计算分配的总积分
    let allocatedCredits = 0;
    for (const [dateKey, credits] of tasksByDate.entries()) {
      const index = dateToIndexMap.get(dateKey);
      data[index] = credits;
      allocatedCredits += credits;
    }
    
    // 如果分配的积分与总积分不一致，调整数据
    if (Math.abs(allocatedCredits - totalValue) > 0.01) {
      // 计算调整因子
      const adjustmentFactor = totalValue / allocatedCredits;
      
      // 调整每天的积分消费
      for (let i = 0; i < data.length; i++) {
        if (data[i] > 0) {
          data[i] = Math.round(data[i] * adjustmentFactor);
        }
      }
      
      // 确保总和等于totalValue
      let currentSum = data.reduce((sum, value) => sum + value, 0);
      let diff = totalValue - currentSum;
      
      // 如果还有差异，调整最后一个非零值
      if (diff !== 0) {
        for (let i = data.length - 1; i >= 0; i--) {
          if (data[i] > 0) {
            data[i] += diff;
            break;
          }
        }
      }
    }
  } else if (totalValue > 0) {
    // 如果没有任务记录但有总积分，使用默认分配方式
    const dataLength = data.length;
    if (dataLength < 3) {
      // 如果数据点太少，均匀分配
      const perDayValue = Math.floor(totalValue / dataLength);
      for (let i = 0; i < dataLength; i++) {
        data[i] = perDayValue;
      }
      // 将剩余的积分分配给最后一天
      data[dataLength - 1] += totalValue - perDayValue * dataLength;
    } else {
      // 最后三天分配积分，模拟最近的消费
      data[dataLength - 1] = Math.round(totalValue * 0.37); // 最后一天 37%
      data[dataLength - 2] = Math.round(totalValue * 0.55); // 倒数第二天 55%
      data[dataLength - 3] = totalValue - data[dataLength - 1] - data[dataLength - 2]; // 倒数第三天，确保总和为totalValue
    }
  }
  
  return data;
}

/**
 * @route   GET /api/credits/usage
 * @desc    获取用户积分使用历史记录
 * @access  私有
 */
router.get('/usage', protect, async (req, res) => {
  try {
    const userId = req.user.id;
    const days = parseInt(req.query.days) || 30; // 默认查询30天内记录
    
    // 获取当前日期和指定天数前的日期
    const now = new Date();
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - days);
    
    // 创建日期标签和空数据数组（用于图表显示）
    const dateLabels = [];
    const usageData = [];
    
    // 生成从开始日期到今天的所有日期
    for (let d = new Date(startDate); d <= now; d.setDate(d.getDate() + 1)) {
      dateLabels.push(d.toISOString().split('T')[0].substring(5)); // 格式为MM-DD
      usageData.push(0); // 初始化为0
    }
    
    // 获取用户的所有功能使用记录，不限时间范围，包含ID字段用于后续更新
    const usages = await FeatureUsage.findAll({
      where: { userId },
      attributes: ['id', 'featureName', 'usageCount', 'lastUsedAt', 'resetDate', 'credits', 'details']
    });
    
    // 初始化功能使用统计
    let featureUsageStats = {};
    let usageRecords = [];
    
    // 跟踪总积分消费和总使用次数
    let totalCreditsUsed = 0;
    let totalAllTimeCreditsUsed = 0;
    let totalUsageCount = 0;
    
    // 收集所有任务和退款记录，用于准确计算积分消费
    let allTasks = [];
    let allRefunds = [];
    
    // 使用Set跟踪已处理的任务ID，避免重复计算
    const processedTaskIdsForTotal = new Set();
    
    // 添加跟踪统计
    console.log(`开始处理用户ID=${userId}的积分使用统计，总共${usages.length}条功能使用记录`);
    
    // 从featureAccess模块获取功能配置
    const { FEATURES } = require('../middleware/featureAccess');
    
    // 处理每种功能
    Object.keys(FEATURES).forEach(featureName => {
      // 初始化该功能的使用情况
      let totalFeatureCreditCost = 0;
      let allTimeFeatureCreditCost = 0;
      
      // 查找该功能的所有使用记录
      const featureUsages = usages.filter(u => u.featureName === featureName);
      
      console.log(`开始处理${featureName}功能的积分统计，用户ID: ${userId}`);
      
      // 如果没有使用记录，则跳过
      if (!featureUsages || featureUsages.length === 0) {
        return;
      }
      
      // 使用第一条记录作为主要记录（用于获取details等信息）
      const usage = featureUsages[0];
      // 初始化任务列表变量，确保每个功能都有这个变量
      let tasks = [];
      
      // 计算该功能的总积分消费（不受时间范围限制）- 使用所有记录的总和
      allTimeFeatureCreditCost = featureUsages.reduce((sum, u) => sum + (u.credits || 0), 0);
      
      console.log(`开始处理${featureName}功能的积分统计，用户ID: ${userId}`);
      
      // 从数据库details字段获取任务记录
      if (usage.details) {
        try {
          const details = JSON.parse(usage.details);
          console.log(`成功解析${featureName}功能的details字段:`, details ? '有数据' : '无数据');
          
          // 获取退款记录
          const refunds = details.refunds || [];
          
          // 收集所有退款记录，用于准确计算积分消费
          if (refunds.length > 0) {
            allRefunds = [...allRefunds, ...refunds];
          }
          
          if (details && details.tasks && Array.isArray(details.tasks)) {
            console.log(`${featureName}功能的details中包含${details.tasks.length}条任务记录`);
            
            // 先排序任务按时间从新到旧
            details.tasks.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
            
            // 收集所有任务记录，用于准确计算积分消费
            // 为每个任务添加功能名称标记，方便后续分析
            const tasksWithFeatureName = details.tasks.map(task => ({
              ...task,
              featureNameTag: featureName
            }));
            allTasks = [...allTasks, ...tasksWithFeatureName];
            
            // 过滤出时间范围内的任务
            tasks = details.tasks.filter(task => 
              new Date(task.timestamp) >= startDate
            );
            
            console.log(`${featureName}功能过滤后在时间范围内的任务数量: ${tasks.length}`);
            
            // 获取任务ID集合，用于去重 - 这很重要，防止任务被重复计算
            const taskIds = new Set(tasks.map(task => task.taskId));
            console.log(`从数据库获取到${tasks.length}条${featureName}任务记录，唯一任务ID数量: ${taskIds.size}`);
            
            // 进行去重处理 - 始终执行去重，防止多个记录条目引用同一任务ID
            console.log(`对${featureName}功能的任务记录进行去重处理`);
            const uniqueTasks = [];
            const processedTaskIds = new Set();
            
            // 首先获取每个任务ID对应的最新任务记录
            const taskMap = new Map();
            for (const task of tasks) {
              const taskId = task.taskId;
              if (!taskId) continue; // 跳过没有任务ID的记录
              
              // 如果已经处理过此任务ID，则跳过
              if (processedTaskIds.has(taskId)) {
                console.log(`跳过重复任务ID: ${taskId}`);
                continue;
              }
              
              // 标记此任务ID已处理
              processedTaskIds.add(taskId);
              
              // 如果是首次遇到此任务ID或者此任务更新，则更新记录
              if (!taskMap.has(taskId) || 
                  (task.creditUpdated && !taskMap.get(taskId).creditUpdated) ||
                  (task.timestamp && new Date(task.timestamp) > new Date(taskMap.get(taskId).timestamp || 0))) {
                taskMap.set(taskId, task);
              }
            }
            
            // 将最新的任务记录添加到结果中
            for (const task of taskMap.values()) {
              uniqueTasks.push(task);
            }
            
            console.log(`${featureName}功能去重后任务数量从${tasks.length}减少到${uniqueTasks.length}`);
            tasks = uniqueTasks;
            
            // 计算时间范围内的积分消费 - 只统计非免费使用且未退款的积分消费
            // 获取已记录的任务ID，用于防止重复计算
            const recordedTaskIds = details.recordedTaskIds || [];
            console.log(`${featureName}功能已记录的任务ID数量: ${recordedTaskIds.length}`);
            
            // 使用Set来跟踪已处理的任务ID，防止重复计算
            const taskIdTracker = new Set();
            
            totalFeatureCreditCost = tasks.reduce((total, task) => {
              const taskId = task.taskId;
              
              // 如果没有任务ID或已处理过此任务，跳过
              if (!taskId || taskIdTracker.has(taskId) || processedTaskIdsForTotal.has(taskId)) {
                return total;
              }
              
              // 标记此任务ID已处理
              taskIdTracker.add(taskId);
              processedTaskIdsForTotal.add(taskId);
              
              // 如果是免费使用，则不计入积分消费
              if (task.isFree) {
                console.log(`跳过免费使用的任务ID=${taskId || '未知'}, 积分=0`);
                return total;
              }
              
              // 检查这个任务是否已经被退款
              const isRefunded = refunds.some(refund => refund.taskId === taskId);
              if (isRefunded) {
                console.log(`跳过已退款的任务ID=${taskId || '未知'}, 积分=0`);
                return total;
              }
              
              const cost = task.creditCost || 0;
              console.log(`统计付费任务ID=${taskId || '未知'}, 功能=${featureName}, 积分=${cost}`);
              return total + cost;
            }, 0);
            console.log(`从${featureName}功能的任务记录计算的时间范围内积分消费: ${totalFeatureCreditCost}`);
          }
        } catch (parseError) {
          console.error(`解析${featureName}功能的details字段失败:`, parseError);
        }
      }
        
        // 将每次任务作为单独的使用记录
        if (tasks.length > 0) {
          console.log(`将${featureName}功能的${tasks.length}条任务添加到使用记录中`);
          
          // 获取退款记录
          let refunds = [];
          if (usage && usage.details) {
            try {
              const details = JSON.parse(usage.details);
              refunds = details.refunds || [];
            } catch (e) {
              console.error(`解析${featureName}功能的退款记录失败:`, e);
            }
          }
          
          // 使用Set跟踪已添加到usageData的任务ID，避免重复计算
          const addedToUsageDataTaskIds = new Set();
          
          tasks.forEach(task => {
            // 检查这个任务是否已经被退款
            const isRefunded = refunds.some(refund => refund.taskId === task.taskId);
            if (isRefunded) {
              console.log(`跳过已退款的任务: ${task.taskId}`);
              return; // 跳过已退款的任务，不添加到使用记录中
            }
            
            // 免费使用时积分为0
            const creditCost = task.isFree ? 0 : (task.creditCost || 0);
            const taskDate = new Date(task.timestamp || now);
            
            // 优先使用任务中的操作描述字段
            let description = task.operationText || `使用${getLocalFeatureName(featureName)}功能`;
            
            // 如果没有操作描述，根据功能类型生成不同的描述
            if (!task.operationText) {
                if (featureName === 'DIGITAL_HUMAN_VIDEO') {
                    // 🔧 修复视频时长显示问题：优先从extraData中获取视频时长
                    let videoDuration = 0;
                    
                    // 优先级顺序：extraData.videoDuration > extraData.originalVideoDuration > task直接字段
                    if (task.extraData && task.extraData.videoDuration) {
                        videoDuration = task.extraData.videoDuration;
                        console.log(`视频数字人使用extraData.videoDuration: ${videoDuration}秒`);
                    } else if (task.extraData && task.extraData.originalVideoDuration) {
                        videoDuration = task.extraData.originalVideoDuration;
                        console.log(`视频数字人使用extraData.originalVideoDuration: ${videoDuration}秒`);
                    } else {
                        videoDuration = task.videoDuration || task.duration || task.actualDuration || 0;
                        console.log(`视频数字人使用直接字段: ${videoDuration}秒`);
                    }
                    
                    // 如果仍然是0，使用默认值
                    if (videoDuration === 0) {
                        videoDuration = 3; // 默认3秒
                        console.log(`视频数字人时长为0，使用默认值: ${videoDuration}秒`);
                    }
                    
                    description = `生成${Math.ceil(videoDuration)}秒视频`;
                } else if (featureName === 'MULTI_IMAGE_TO_VIDEO') {
                    // 从任务元数据中获取视频时长信息
                    let duration = 0;
                    if (task.metadata && task.metadata.duration) {
                        duration = task.metadata.duration;
                    } else {
                        duration = task.actualDuration || task.duration || task.videoDuration || 0;
                    }
                    description = `处理${duration}秒视频`;
                } else if (featureName === 'VIDEO_SUBTITLE_REMOVER' || featureName === 'VIDEO_STYLE_REPAINT') {
                    // 🔧 重要修复：优先使用已保存的操作描述，确保显示原始视频时长
                    if (task.operationText) {
                      description = task.operationText;
                      console.log(`使用已保存的操作描述: ${description}`);
                    } else {
                      // 视频风格重绘和视频相关功能可能在多个字段保存了视频时长
                      // 🔧 核心修复：优先使用originalVideoDuration（原始上传视频时长）
                      // 而不是apiProcessedDuration或actualDuration（API处理后的时长）
                      let duration = task.originalVideoDuration || task.videoDuration || task.actualDuration || task.duration || 
                                    (task.extraData && task.extraData.videoDuration ? task.extraData.videoDuration : 0);
                      
                      console.log(`视频时长字段优先级: originalVideoDuration=${task.originalVideoDuration}, videoDuration=${task.videoDuration}, actualDuration=${task.actualDuration}, 最终使用=${duration}`);
                      
                      // 特别针对视频风格重绘，从任务详情中寻找更多可能的字段
                      if (featureName === 'VIDEO_STYLE_REPAINT' && duration === 0) {
                        // 如果没找到时长信息，尝试查看是否有分辨率和计算的积分信息来估算时长
                        const creditCost = task.creditCost || 0;
                        const resolution = task.resolution || task.min_len || 540;
                        const rate = resolution <= 540 ? 3 : 6;
                        
                        // 如果有积分信息和费率，可以反推时长
                        if (creditCost > 0 && rate > 0) {
                          duration = Math.ceil(creditCost / rate);
                          console.log(`通过积分和费率估算视频时长: ${creditCost}积分 / ${rate}积分/秒 = ${duration}秒`);
                        }
                      }
                      
                      description = `处理${Math.ceil(duration)}秒视频`;
                    }
                } else if (featureName === 'image-removal') {
                    description = '图像智能消除';
                }
            }
            
            // 🔧 修复积分使用记录显示逻辑：使用任务创建时已确定的免费状态，避免重复计算导致状态混乱
            let displayCredits;
            let isActuallyFree;
            
            // 修复局部重绘功能显示免费的问题
            if (featureName === 'LOCAL_REDRAW') {
              // 局部重绘功能特殊处理
              // 检查任务状态和实际积分消费
              if (task.status === 'completed' || task.status === 'SUCCEEDED') {
                // 已完成的任务，检查积分消费
                const { FEATURES } = require('../middleware/featureAccess');
                const featureConfig = FEATURES[featureName];
                
                // 修复免费状态判断逻辑
                // 如果是第一次使用，显示免费
                if (task.isFree === true) {
                  displayCredits = "免费";
                  isActuallyFree = true;
                } else {
                  // 非免费使用，显示标准积分
                  displayCredits = featureConfig.creditCost;
                  isActuallyFree = false;
                  
                  // 打印日志，记录局部重绘付费使用情况
                  console.log(`局部重绘付费使用: 任务ID=${task.taskId}, 积分=${displayCredits}, 是否免费=${isActuallyFree}`); 
                }
              } else {
                // 未完成的任务，显示待定
                displayCredits = "待定";
                isActuallyFree = task.isFree || false;
              }
            } else if (featureName === 'IMAGE_EDIT') {
              // 🔧 指令编辑功能特殊处理（与局部重绘类似）
              // 指令编辑是创建时扣费的功能
              if (task.status === 'completed' || task.status === 'SUCCEEDED') {
                // 已完成的任务，检查积分消费
                const { FEATURES } = require('../middleware/featureAccess');
                const featureConfig = FEATURES[featureName];
                
                // 修复免费状态判断逻辑
                // 如果是第一次使用，显示免费
                if (task.isFree === true) {
                  displayCredits = "免费";
                  isActuallyFree = true;
                  console.log(`指令编辑免费使用: 任务ID=${task.taskId}, 积分=免费, isFree=${task.isFree}`);
                } else if (task.creditCost === 0 && task.isFree !== false) {
                  // 如果creditCost是0且isFree不是明确的false，可能是首次免费使用
                  displayCredits = "免费";
                  isActuallyFree = true;
                  console.log(`指令编辑首次免费使用(creditCost=0): 任务ID=${task.taskId}, 积分=免费`);
                } else {
                  // 非免费使用，显示标准积分
                  displayCredits = featureConfig.creditCost;
                  isActuallyFree = false;
                  console.log(`指令编辑付费使用: 任务ID=${task.taskId}, 积分=${displayCredits}, isFree=${task.isFree}, creditCost=${task.creditCost}`);
                }
              } else {
                // 未完成的任务，显示待定
                displayCredits = "待定";
                isActuallyFree = task.isFree || false;
              }
            } else if (task.isFree === true) {
              // 真正的免费使用（任务创建时已正确判断）
              displayCredits = "免费";
              isActuallyFree = true;
            } else if (task.creditCost === 0 || creditCost === 0) {
              // 防重复扣费导致的0积分（超过免费次数但因修复而不扣费）
              // 需要从功能配置中获取标准积分消费
              const { FEATURES } = require('../middleware/featureAccess');
              const featureConfig = FEATURES[featureName];
              let standardCost = featureConfig?.creditCost || 0;
              
              // 🔧 修复图生视频和文生视频功能的积分显示问题
              if (typeof standardCost === 'function') {
                // 对于文生视频功能，固定显示15积分
                if (featureName === 'text-to-video') {
                  standardCost = 15;
                } else if (featureName === 'image-to-video') {
                  // 对于图生视频功能，固定显示15积分
                  standardCost = 15;
                } else {
                  // 其他函数类型的积分计算，调用函数获取默认值
                  standardCost = standardCost({}) || 0;
                }
              }
              
              displayCredits = standardCost;
              isActuallyFree = false;
            } else {
              // 正常的付费使用
              displayCredits = creditCost;
              isActuallyFree = false;
            }
            
            // 添加单独的使用记录
            // 特殊处理视频数字人功能，确保记录显示在使用记录中
            const isDigitalHumanVideo = featureName === 'DIGITAL_HUMAN_VIDEO';
            if (isDigitalHumanVideo) {
              console.log(`添加视频数字人使用记录: 任务ID=${task.taskId}, 状态=${task.status}, 积分=${displayCredits}, 是否免费=${isActuallyFree}, 时间=${taskDate.toLocaleString('zh-CN')}`);
            }
            
            usageRecords.push({
              date: taskDate.toLocaleString('zh-CN', {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
              }).replace(/\//g, '-'),
              timestamp: taskDate.getTime(),
              feature: getLocalFeatureName(featureName),
              description: description,
              credits: displayCredits, // 使用修复后的显示逻辑
              isFree: isActuallyFree, // 使用修复后的免费标记
              taskId: task.taskId, // 添加任务ID，方便调试
              status: task.status, // 添加任务状态，方便调试
              featureNameTag: featureName // 添加原始功能名称标记，便于调试
            });
            
            // 特殊处理局部重绘功能，记录日志
            if (featureName === 'LOCAL_REDRAW') {
              console.log(`局部重绘使用记录: 任务ID=${task.taskId}, 状态=${task.status}, 积分=${displayCredits}, 是否免费=${isActuallyFree}, 原始免费状态=${task.isFree}`);
            }
            
            // 更新对应日期的使用量 - 仅统计非免费使用且未退款的任务
            // 对于免费使用或已退款任务，不更新积分消费数据
            if (!task.isFree && !addedToUsageDataTaskIds.has(task.taskId)) {
              // 优先使用standardCreditCost字段（如果存在），否则使用creditCost
              const numericCreditCost = task.standardCreditCost !== undefined ? 
                task.standardCreditCost : 
                (typeof creditCost === 'number' ? creditCost : 0);
                
              if (numericCreditCost > 0) {
                const dateIndex = dateLabels.findIndex(date => 
                  date === taskDate.toISOString().split('T')[0].substring(5)
                );
                if (dateIndex !== -1) {
                  // 添加日志，跟踪每次积分添加前后的值
                  const beforeValue = usageData[dateIndex];
                  
                  // 特别处理文生视频和图生视频功能，确保免费任务不计入积分
                  if (featureName === 'text-to-video' || featureName === 'image-to-video') {
                    console.log(`处理${featureName === 'text-to-video' ? '文生视频' : '图生视频'}任务: ID=${task.taskId}, 是否免费=${task.isFree}, 积分=${numericCreditCost}${task.standardCreditCost !== undefined ? ' (标准积分)' : ''}`);
                    // 再次确认这不是免费任务
                    if (task.isFree === true || numericCreditCost <= 0) {
                      console.log(`跳过免费${featureName === 'text-to-video' ? '文生视频' : '图生视频'}任务: ${task.taskId}`);
                      return; // 跳过此次循环，不添加积分
                    }
                  }
                  
                  // 特别处理视频去字幕功能，确保免费任务不计入积分 - 参照文生视频的处理逻辑
                  if (featureName === 'VIDEO_SUBTITLE_REMOVER') {
                    console.log(`处理视频去字幕任务: ID=${task.taskId}, 是否免费=${task.isFree}, 积分=${numericCreditCost}`);
                    // 再次确认这不是免费任务
                    if (task.isFree === true || numericCreditCost <= 0) {
                      console.log(`跳过免费视频去字幕任务: ${task.taskId}`);
                      return; // 跳过此次循环，不添加积分
                    }
                  }
                  
                  // 确保任务不是免费的，且有有效的积分消费
                  if (task.isFree === true || numericCreditCost <= 0) {
                    console.log(`跳过零积分或免费任务: ID=${task.taskId}, 功能=${featureName}, 积分=${numericCreditCost}, 是否免费=${task.isFree}`);
                    return; // 跳过此次循环，不添加积分
                  }
                  
                  usageData[dateIndex] += numericCreditCost;
                  console.log(`添加积分到日期 ${dateLabels[dateIndex]}: 任务ID=${task.taskId}, 功能=${featureName}, 积分=${numericCreditCost}${task.standardCreditCost !== undefined ? ' (标准积分)' : ''}, 之前=${beforeValue}, 之后=${usageData[dateIndex]}`);
                  
                  // 标记此任务ID已添加到usageData，防止重复计算
                  addedToUsageDataTaskIds.add(task.taskId);
                }
              }
            } else if (task.isFree) {
              console.log(`跳过免费任务积分计算: 任务ID=${task.taskId}, 功能=${featureName}`);
            }
          });
        }
      
      // 记录最终统计结果
      console.log(`${featureName}功能统计完成 - 任务数量:${tasks.length}, 积分消费:${totalFeatureCreditCost}`);
      
      // 开始处理图片翻译功能的积分统计，用户ID: ${userId}
      if (featureName === 'translate') {
        // 图片翻译功能的特殊处理
        // 修复积分计算重复问题，仅使用实际任务数量
        let actualUsageCount = 0;
        
        // 如果有任务记录，使用任务的数量而不是数据库中的usageCount
        if (tasks && tasks.length > 0) {
          // 对于图片翻译，统计实际任务数即可，数据库记录可能重复
          actualUsageCount = tasks.length;
          console.log(`图片翻译功能使用任务数量作为实际使用次数: ${actualUsageCount}`);
        } else {
          // 没有任务记录则使用所有数据库记录的总和
          actualUsageCount = featureUsages.reduce((sum, u) => sum + (u.usageCount || 0), 0);
        }
        
        // 将实际使用次数应用到featureUsageStats
        featureUsageStats[featureName] = {
          name: getLocalFeatureName(featureName),
          credits: totalFeatureCreditCost,
          count: actualUsageCount,
          usageCount: actualUsageCount
        };
        
        // 累加总积分消费和总使用次数
        totalCreditsUsed += totalFeatureCreditCost;
        totalAllTimeCreditsUsed += allTimeFeatureCreditCost;
        totalUsageCount += actualUsageCount;
        
        console.log(`设置${featureName}功能的最终统计次数: ${featureUsageStats[featureName].usageCount}`);
      } 
      // 开始处理图生视频功能的积分统计，用户ID: ${userId}
      else if (featureName === 'image-to-video') {
        // 图生视频功能的特殊处理
        // 修复积分计算重复问题，仅使用实际任务数量
        let actualUsageCount = 0;
        
        // 对于图生视频功能，需要特别处理details格式
        if (usage.details) {
          try {
            const details = JSON.parse(usage.details);
            
            // 处理两种数据格式：
            // 1. 新格式：{ tasks: [...], refunds: [...] }
            // 2. 旧格式：直接是任务数组 [...]
            if (details.tasks && Array.isArray(details.tasks)) {
              // 新格式
              tasks = details.tasks;
            } else if (Array.isArray(details)) {
              // 旧格式：直接是任务数组
              tasks = details;
            }
            
            console.log(`图生视频功能解析到${tasks.length}条任务记录`);
          } catch (e) {
            console.error(`解析图生视频功能的details字段失败:`, e);
          }
        }
        
        // 计算图生视频功能的积分消费
        if (tasks && tasks.length > 0) {
          // 🔧 修复重复记录问题：使用Map去重，只保留每个taskId的最新记录
          const taskMap = new Map();
          tasks.forEach(task => {
            const existingTask = taskMap.get(task.taskId);
            // 如果不存在或新任务状态为completed，则更新
            if (!existingTask || task.status === 'completed' || task.status === 'SUCCEEDED') {
              taskMap.set(task.taskId, task);
            }
          });
          
          // 使用去重后的任务数组
          const uniqueTasks = Array.from(taskMap.values());
          actualUsageCount = uniqueTasks.length;
          
          console.log(`图生视频功能原始任务数: ${tasks.length}, 去重后任务数: ${uniqueTasks.length}`);
          
          // 计算积分消费：遍历去重后的任务记录，累加非免费任务的积分
          uniqueTasks.forEach(task => {
            if (!task.isFree && task.creditCost > 0) {
              totalFeatureCreditCost += task.creditCost;
            }
          });
          
          // 更新tasks为去重后的数组，供后续使用记录使用
          tasks = uniqueTasks;
          
          console.log(`图生视频功能使用任务数量作为实际使用次数: ${actualUsageCount}, 积分消费: ${totalFeatureCreditCost}`);
        } else {
          // 没有任务记录则使用所有数据库记录的总和
          actualUsageCount = featureUsages.reduce((sum, u) => sum + (u.usageCount || 0), 0);
          // 如果没有任务记录，使用数据库中的积分记录
          totalFeatureCreditCost = allTimeFeatureCreditCost;
        }
        
        // 将实际使用次数应用到featureUsageStats
        featureUsageStats[featureName] = {
          name: getLocalFeatureName(featureName),
          credits: totalFeatureCreditCost,
          count: actualUsageCount,
          usageCount: actualUsageCount
        };
        
        // 累加总积分消费和总使用次数
        totalCreditsUsed += totalFeatureCreditCost;
        totalAllTimeCreditsUsed += allTimeFeatureCreditCost;
        totalUsageCount += actualUsageCount;
        
        console.log(`设置${featureName}功能的最终统计次数: ${featureUsageStats[featureName].usageCount}, 积分: ${totalFeatureCreditCost}`);
        
        // 🔧 修复重复记录问题：图生视频的使用记录已在通用逻辑中添加（第1017-1233行），这里不需要再添加
        // 通用逻辑已经处理了去重、时间过滤、状态过滤等所有逻辑
        console.log(`图生视频功能的使用记录已在通用逻辑中添加，跳过重复添加`)
      } 
      // 特别处理图片高清放大功能(IMAGE_SHARPENING)
      // 🔧 修复重复记录问题：移除text-to-video和image-to-video，因为它们已经在通用逻辑中处理了
      else if (featureName === 'IMAGE_SHARPENING' || featureName === 'image-upscaler' || featureName === 'IMAGE_COLORIZATION' || 
               featureName === 'GLOBAL_STYLE' || featureName === 'LOCAL_REDRAW' || featureName === 'DIANTU' ||
               featureName === 'MULTI_IMAGE_TO_VIDEO' || featureName === 'VIDEO_STYLE_REPAINT' || featureName === 'DIGITAL_HUMAN_VIDEO' || 
               featureName === 'VIRTUAL_SHOE_MODEL' || featureName === 'VIDEO_SUBTITLE_REMOVER') {
        // 图片和视频相关功能的特殊处理（图片高清放大、图片上色、全局风格化、局部重绘、垫图、多图转视频、视频风格重绘）
        // 修复积分计算重复问题，仅使用实际任务数量
        let actualUsageCount = 0;
        
        // 如果有任务记录，使用任务的数量而不是数据库中的usageCount
        if (tasks && tasks.length > 0) {
          // 获取退款记录
          let refunds = [];
          if (usage && usage.details) {
            try {
              const details = JSON.parse(usage.details);
              refunds = details.refunds || [];
            } catch (e) {
              console.error(`解析${featureName}功能的退款记录失败:`, e);
            }
          }
          
          // 统计未退款的任务数作为实际使用次数
          const nonRefundedTasks = tasks.filter(task => {
            return !refunds.some(refund => refund.taskId === task.taskId);
          });
          actualUsageCount = nonRefundedTasks.length;
          
          // 根据功能名称设置显示名称
          let featureNameDisplay = '';
          switch(featureName) {
            case 'IMAGE_COLORIZATION': 
              featureNameDisplay = '图片上色'; 
              break;
            case 'IMAGE_SHARPENING':
            case 'image-upscaler':
              featureNameDisplay = '图片高清放大';
              break;
            case 'GLOBAL_STYLE':
              featureNameDisplay = '全局风格化';
              break;
            case 'LOCAL_REDRAW':
              featureNameDisplay = '局部重绘';
              break;
            case 'DIANTU':
              featureNameDisplay = 'AI卡通定制';
              break;
            case 'DIGITAL_HUMAN_VIDEO':
              featureNameDisplay = '视频数字人';
              break;
            case 'VIRTUAL_SHOE_MODEL':
              featureNameDisplay = '鞋靴虚拟试穿';
              break;
            case 'VIDEO_SUBTITLE_REMOVER':
              featureNameDisplay = '视频去除字幕';
              break;
            default:
              featureNameDisplay = getLocalFeatureName(featureName);
          }
          
          console.log(`${featureNameDisplay}功能使用未退款任务数量作为实际使用次数: ${actualUsageCount} (总任务数: ${tasks.length}, 退款数: ${tasks.length - actualUsageCount})`);
          
          // 计算免费任务和付费任务的数量（只计算未退款的任务）
          const freeTasks = nonRefundedTasks.filter(task => task.isFree === true);
          const paidTasks = nonRefundedTasks.filter(task => !task.isFree);
          console.log(`${featureNameDisplay}功能免费任务数: ${freeTasks.length}, 付费任务数: ${paidTasks.length}`);
          
          // 验证积分消费是否正确
          const calculatedCost = paidTasks.reduce((sum, task) => {
            // 优先使用standardCreditCost字段（如果存在），否则使用creditCost
            const cost = task.standardCreditCost !== undefined ? task.standardCreditCost : (task.creditCost || 0);
            return sum + cost;
          }, 0);
          console.log(`${featureNameDisplay}功能积分计算: 从任务计算=${calculatedCost}，当前值=${totalFeatureCreditCost}`);
          
          // 始终使用从任务计算得出的积分消费，这样可以确保免费任务不会被计入
          totalFeatureCreditCost = calculatedCost;
          
          // 特别处理文生视频功能，确保积分计算正确
          if (featureName === 'text-to-video' || featureName === 'image-to-video') {
            console.log(`${featureName === 'text-to-video' ? '文生视频' : '图生视频'}功能特殊处理: 付费任务数=${paidTasks.length}, 免费任务数=${freeTasks.length}`);
            
            // 再次验证积分计算是否正确
            const verifiedCost = paidTasks.reduce((sum, task) => {
              // 优先使用standardCreditCost字段（如果存在），否则使用creditCost
              const cost = task.standardCreditCost !== undefined ? task.standardCreditCost : (task.creditCost || 0);
              console.log(`${featureName === 'text-to-video' ? '文生视频' : '图生视频'}付费任务: ID=${task.taskId}, 积分=${cost}${task.standardCreditCost !== undefined ? ' (标准积分)' : ''}`);
              return sum + cost;
            }, 0);
            
            console.log(`${featureName === 'text-to-video' ? '文生视频' : '图生视频'}功能积分再次验证: ${verifiedCost}`);
            
            // 如果验证的积分与计算的积分不一致，使用验证的积分
            if (verifiedCost !== totalFeatureCreditCost) {
              console.log(`${featureName === 'text-to-video' ? '文生视频' : '图生视频'}功能积分计算不一致，使用验证值: ${verifiedCost}，原值: ${totalFeatureCreditCost}`);
              totalFeatureCreditCost = verifiedCost;
            }
            
            // 确保免费任务不会被计入积分消费
            freeTasks.forEach(task => {
              console.log(`${featureName === 'text-to-video' ? '文生视频' : '图生视频'}免费任务确认: ID=${task.taskId}, 积分=0`);
              // 确保此任务在usageData中不会被计入积分
              task.creditCost = 0;
              task.standardCreditCost = 0;
              task.isFree = true;
            });
          }
          
          // 特别处理视频去字幕功能，确保积分计算正确 - 参照文生视频的处理逻辑
          if (featureName === 'VIDEO_SUBTITLE_REMOVER') {
            console.log(`视频去字幕功能特殊处理: 付费任务数=${paidTasks.length}, 免费任务数=${freeTasks.length}`);
            
            // 再次验证积分计算是否正确
            const verifiedCost = paidTasks.reduce((sum, task) => {
              const cost = task.creditCost || 0;
              console.log(`视频去字幕付费任务: ID=${task.taskId}, 积分=${cost}`);
              return sum + cost;
            }, 0);
            
            console.log(`视频去字幕功能积分再次验证: ${verifiedCost}`);
            
            // 如果验证的积分与计算的积分不一致，使用验证的积分
            if (verifiedCost !== totalFeatureCreditCost) {
              console.log(`视频去字幕功能积分计算不一致，使用验证值: ${verifiedCost}，原值: ${totalFeatureCreditCost}`);
              totalFeatureCreditCost = verifiedCost;
            }
            
            // 确保免费任务不会被计入积分消费
            freeTasks.forEach(task => {
              console.log(`视频去字幕免费任务确认: ID=${task.taskId}, 积分=0`);
              // 确保此任务在usageData中不会被计入积分
              task.creditCost = 0;
              task.isFree = true;
            });
          }
          
          // 更新任务列表，确保免费任务正确标记
          for (const task of tasks) {
            if (task.isFree === undefined) {
              console.log(`发现未标记是否免费的任务ID=${task.taskId || '未知'}，检查积分值确定是否免费`);
              task.isFree = !task.creditCost || task.creditCost === 0;
              console.log(`根据积分值${task.creditCost}将任务标记为${task.isFree ? '免费' : '付费'}`);
            }
          }
        } else {
          // 没有任务记录则使用所有数据库记录的总和
          actualUsageCount = featureUsages.reduce((sum, u) => sum + (u.usageCount || 0), 0);
          
          // 根据功能名称设置显示名称
          let featureNameDisplay = '';
          switch(featureName) {
            case 'IMAGE_COLORIZATION': 
              featureNameDisplay = '图片上色'; 
              break;
            case 'IMAGE_SHARPENING':
            case 'image-upscaler':
              featureNameDisplay = '图片高清放大';
              break;
            case 'GLOBAL_STYLE':
              featureNameDisplay = '全局风格化';
              break;
            case 'LOCAL_REDRAW':
              featureNameDisplay = '局部重绘';
              break;
            case 'DIANTU':
              featureNameDisplay = 'AI卡通定制';
              break;
            case 'DIGITAL_HUMAN_VIDEO':
              featureNameDisplay = '视频数字人';
              break;
            case 'VIRTUAL_SHOE_MODEL':
              featureNameDisplay = '鞋靴虚拟试穿';
              break;
            default:
              featureNameDisplay = getLocalFeatureName(featureName);
          }
          
          console.log(`${featureNameDisplay}功能没有任务记录，使用数据库记录的使用次数: ${actualUsageCount}`);
        }
        
        // 确保功能统计数据正确反映实际使用情况，包括免费使用和付费使用
        // 计算免费和付费任务数量（如果有任务记录）
        let freeTaskCount = 0;
        let paidTaskCount = 0;
        
        if (tasks && tasks.length > 0) {
          // 获取退款记录
          let refunds = [];
          if (usage && usage.details) {
            try {
              const details = JSON.parse(usage.details);
              refunds = details.refunds || [];
            } catch (e) {
              console.error(`解析${featureName}功能的退款记录失败:`, e);
            }
          }
          
          // 统计未退款的任务
          const nonRefundedTasks = tasks.filter(task => {
            return !refunds.some(refund => refund.taskId === task.taskId);
          });
          
          freeTaskCount = nonRefundedTasks.filter(task => task.isFree === true).length;
          paidTaskCount = nonRefundedTasks.filter(task => !task.isFree).length;
        }
        
        // 对于垫图功能，使用所有数据库记录的usageCount字段总和，而不是计算的actualUsageCount
        // 因为垫图功能包含免费使用，应该计入总使用次数
        let finalUsageCount = actualUsageCount;
        if (featureName === 'DIANTU') {
          const totalUsageCount = featureUsages.reduce((sum, u) => sum + (u.usageCount || 0), 0);
          if (totalUsageCount > 0) {
            finalUsageCount = totalUsageCount;
            console.log(`垫图功能使用所有数据库记录的usageCount总和: ${finalUsageCount}，而不是计算的actualUsageCount: ${actualUsageCount}`);
          }
        }
        
        featureUsageStats[featureName] = {
          name: getLocalFeatureName(featureName),
          credits: totalFeatureCreditCost,
          count: finalUsageCount,
          usageCount: finalUsageCount,
          freeTasks: freeTaskCount,
          paidTasks: paidTaskCount
        };
        
        // 仅累加付费使用的积分消费
        totalCreditsUsed += totalFeatureCreditCost;
        totalAllTimeCreditsUsed += allTimeFeatureCreditCost;
        totalUsageCount += finalUsageCount;
        
        console.log(`设置${featureName}功能的最终统计: 总次数=${featureUsageStats[featureName].usageCount}, 积分消费=${totalFeatureCreditCost}, 免费次数=${freeTaskCount}, 付费次数=${paidTaskCount}`);
      } else {
        // 获取正确的使用次数 - 对于大多数功能，我们应该使用实际任务数
        // 对于亚马逊助手功能，需要额外处理可能出现的重复计数问题
        let actualUsageCount;
        
        // 对于亚马逊类型的功能，使用任务数作为实际使用次数，避免前端重复记录问题
        if (featureName.startsWith('amazon_') || featureName === 'product_comparison' || 
            featureName === 'product_improvement_analysis' || featureName === 'fba_claim_email') {
          // 使用去重后的任务数作为实际使用次数，防止重复计数
          actualUsageCount = tasks.length > 0 ? tasks.length : featureUsages.reduce((sum, u) => sum + (u.usageCount || 0), 0);
          console.log(`亚马逊助手功能${featureName}使用任务数作为实际使用次数: ${actualUsageCount}`);
        } 
        // 🔧 修复文生视频使用次数统计问题：使用任务数量而不是数据库记录
        else if (featureName === 'text-to-video') {
          // 文生视频功能使用任务数作为实际使用次数
          actualUsageCount = tasks.length > 0 ? tasks.length : featureUsages.reduce((sum, u) => sum + (u.usageCount || 0), 0);
          console.log(`文生视频功能使用任务数作为实际使用次数: ${actualUsageCount} (任务数: ${tasks.length})`);
        }
        else {
          // 其他功能仍然使用所有数据库记录的使用次数总和
          actualUsageCount = featureUsages.reduce((sum, u) => sum + (u.usageCount || 0), 0);
        }
        
        // 对于数字人视频等特殊功能，已经在任务记录中计算了积分消费，直接使用任务记录的积分总和
        // 🔧 修复重复处理问题：移除image-to-video（它有专门的处理分支），添加text-to-video到这里处理
        if (featureName === 'DIGITAL_HUMAN_VIDEO' || featureName === 'MULTI_IMAGE_TO_VIDEO' || 
            featureName === 'VIDEO_SUBTITLE_REMOVER' || featureName === 'VIDEO_STYLE_REPAINT' ||
            featureName === 'text-to-video' ||
            featureName === 'image-expansion' || featureName === 'IMAGE_SHARPENING' ||
            featureName === 'image-upscaler' || featureName === 'scene-generator' ||
            featureName === 'marketing-images' || featureName === 'translate' || featureName === 'cutout' ||
            featureName === 'VIRTUAL_MODEL_VTON' || featureName === 'IMAGE_COLORIZATION' ||
            featureName === 'GLOBAL_STYLE' || featureName === 'DIANTU' || featureName === 'image-removal' ||
            featureName === 'LOCAL_REDRAW' || featureName === 'VIRTUAL_SHOOT') {
          
          // 获取退款记录
          let refunds = [];
          if (usage && usage.details) {
            try {
              const details = JSON.parse(usage.details);
              refunds = details.refunds || [];
            } catch (e) {
              console.error(`解析${featureName}功能的退款记录失败:`, e);
            }
          }
          
          // 使用Set跟踪已处理的任务ID，避免重复计算
          const taskIdTracker = new Set();
          
          totalFeatureCreditCost = tasks.reduce((total, task) => {
            const taskId = task.taskId;
            
            // 如果没有任务ID或已处理过此任务，跳过
            if (!taskId || taskIdTracker.has(taskId)) {
              return total;
            }
            
            // 标记此任务ID已处理
            taskIdTracker.add(taskId);
            
            // 如果是免费使用，则不计入积分消费
            if (task.isFree) {
              console.log(`跳过免费使用的任务ID=${taskId || '未知'}, 积分=0`);
              return total;
            }
            
            // 检查任务是否已退款
            const isRefunded = refunds.some(refund => refund.taskId === taskId);
            if (isRefunded) {
              console.log(`跳过已退款的任务ID=${taskId || '未知'}, 积分=${task.creditCost || 0}`);
              return total;
            }
            
            const creditCost = task.creditCost || 0;
            console.log(`计算任务ID=${taskId || '未知'}, 积分=${creditCost}`);
            return total + creditCost;
          }, 0);
        }
        // 对于其他功能，仍然使用数据库记录的积分消费
        else if (usage && usage.credits > 0) {
          // 总积分使用最准确的来源是数据库记录
          totalFeatureCreditCost = usage.credits;
          console.log(`使用数据库记录的${featureName}功能积分消费作为最终统计: ${totalFeatureCreditCost}`);
        }
        
        console.log(`${featureName}功能最终使用次数: ${actualUsageCount} (数据库记录: ${usage ? usage.usageCount : 0}, 任务数: ${tasks.length})`);
        
        // 将功能记录添加到统计数据中
        featureUsageStats[featureName] = {
          name: getLocalFeatureName(featureName),
          credits: totalFeatureCreditCost,
          count: actualUsageCount,
          usageCount: actualUsageCount
        };
        
        // 累加总使用次数，但不要重复累加积分（已经在上面累加过了）
        totalUsageCount += actualUsageCount;
        
        console.log(`设置${featureName}功能的最终统计次数: ${featureUsageStats[featureName].usageCount}`);
        console.log(`${featureName}功能统计完成 - 任务数量:${tasks.length}, 积分消费:${totalFeatureCreditCost}`);
      }
    });
    
    // 按日期降序排序
    usageRecords.sort((a, b) => {
      const tb = b.timestamp !== undefined ? b.timestamp : new Date(b.date).getTime();
      const ta = a.timestamp !== undefined ? a.timestamp : new Date(a.date).getTime();
      return tb - ta;
    });
    
    // 调试日志：检查视频数字人功能的使用记录
    const digitalHumanRecords = usageRecords.filter(record => record.featureNameTag === 'DIGITAL_HUMAN_VIDEO');
    console.log(`视频数字人功能使用记录数量: ${digitalHumanRecords.length}`);
    if (digitalHumanRecords.length > 0) {
      digitalHumanRecords.forEach((record, index) => {
        console.log(`视频数字人记录[${index}]: 任务ID=${record.taskId}, 状态=${record.status}, 积分=${record.credits}, 是否免费=${record.isFree}, 时间=${record.date}`);
      });
    } else {
      console.log('未找到视频数字人功能的使用记录，检查数据库和任务记录');
    }
    
    // 计算功能使用百分比
    const featureUsage = [];
    
    // 修改逻辑：即使totalCreditsUsed为0，也显示功能使用情况
    // 定义不同功能的颜色 - 使用完全不同的鲜明颜色方案
    const colors = {
      // 主要原色系
      'image-upscaler': 'rgb(220, 53, 69)',        // 图像高清放大 - 鲜红色
      'text-to-video': 'rgb(176, 15, 20)',         // 文生视频 - 深红色
      'VIDEO_STYLE_REPAINT': 'rgb(240, 96, 96)',   // 视频风格重绘 - 浅红色
      
      // 橙色系
      'VIDEO_SUBTITLE_REMOVER': 'rgb(253, 126, 20)', // 视频去除字幕 - 橙色
      'cutout': 'rgb(255, 193, 7)',                // 智能抠图 - 金黄色
      'IMAGE_EDIT': 'rgb(214, 158, 46)',           // 图像指令编辑 - 金棕色
      
      // 黄色系
      'amazon_review_analysis': 'rgb(255, 236, 0)',  // 亚马逊客户评论分析 - 鲜黄色
      
      // 绿色系 - 使用不同色调
      'translate': 'rgb(16, 185, 129)',            // 图片翻译 - 蓝绿色
      'image-expansion': 'rgb(170, 222, 40)',      // 智能扩图 - 黄绿色（柠檬绿）
      'IMAGE_SHARPENING': 'rgb(40, 167, 69)',      // 模糊图片变清晰 - 深绿色
      'IMAGE_COLORIZATION': 'rgb(0, 230, 118)',    // 图像上色 - 浅绿色
      
      // 蓝色系 - 使用不同色调
      'DIGITAL_HUMAN_VIDEO': 'rgb(7, 71, 166)',    // 视频数字人 - 深蓝色
      'scene-generator': 'rgb(32, 156, 238)',      // 场景图生成 - 天蓝色
      'GLOBAL_STYLE': 'rgb(0, 123, 255)',          // 全局风格化 - 亮蓝色
      'image-to-video': 'rgb(13, 71, 161)',        // 图生视频 - 海军蓝
      'marketing-images': 'rgb(83, 109, 254)',     // AI营销图生成 - 靛蓝色
      
      // 青色系
      'VIRTUAL_MODEL_VTON': 'rgb(0, 188, 212)',    // 智能虚拟模特试穿 - 青色
      
      // 紫色系 - 使用不同色调
      'model-skin-changer': 'rgb(139, 92, 246)',   // 模特换肤 - 紫色
      'CLOTH_SEGMENTATION': 'rgb(96, 19, 186)',    // 智能服饰分割 - 深紫色
      'MULTI_IMAGE_TO_VIDEO': 'rgb(186, 104, 200)', // 多图转视频 - 淡紫色
      'LOCAL_REDRAW': 'rgb(233, 30, 99)',          // 局部重绘 - 粉红色
      
      // 棕色系
      'clothing-simulation': 'rgb(130, 74, 54)',   // 模拟试衣 - 棕色
      
      // 灰黑系
      'image-removal': 'rgb(52, 58, 64)',          // 图像智能消除 - 深灰色
      'DIANTU': 'rgb(73, 80, 87)',                 // 垫图 - 灰色
      
      // 亚马逊功能相关颜色
      'amazon_video_script': 'rgb(75, 192, 192)',     // 亚马逊广告视频脚本生成
      'product_improvement_analysis': 'rgb(255, 159, 64)', // 选品的改款分析和建议
      'amazon_brand_info': 'rgb(54, 162, 235)',      // 品牌信息收集和总结
      'amazon_brand_naming': 'rgb(255, 99, 132)',    // 亚马逊品牌起名
      'amazon_listing': 'rgb(255, 206, 86)',         // 亚马逊Listing写作与优化
      'amazon_search_term': 'rgb(153, 102, 255)',    // 亚马逊后台搜索词
      'amazon_review_analysis': 'rgb(255, 159, 64)', // 亚马逊客户评论分析
      'amazon_consumer_insights': 'rgb(54, 162, 235)', // 亚马逊消费者洞察专家
      'amazon_customer_email': 'rgb(255, 99, 132)',  // 亚马逊客户邮件回复
      'fba_claim_email': 'rgb(75, 192, 192)',    // FBA索赔邮件
      'amazon_review_generator': 'rgb(153, 102, 255)', // 亚马逊评论生成
      'amazon_review_response': 'rgb(255, 159, 64)', // 亚马逊评论回复
      'product_comparison': 'rgb(255, 159, 64)',     // 产品对比
      'amazon_post_creator': 'rgb(75, 192, 192)',    // 创建亚马逊Post
      'amazon_keyword_recommender': 'rgb(153, 102, 255)', // 亚马逊关键词推荐
      'amazon_case_creator': 'rgb(255, 159, 64)',     // 亚马逊客服case内容
    };
    
    Object.keys(featureUsageStats).forEach(key => {
      const stat = featureUsageStats[key];
      // 只添加有积分消费或者有成功任务的功能记录
      // 如果积分为0且使用次数大于0，说明可能是免费使用或者已退款，需要进一步判断
      if (stat.count > 0) {
        // 对于鞋靴虚拟试穿等功能，如果积分为0但使用次数大于0，检查是否有成功的任务
        if (stat.credits === 0 && stat.count > 0) {
          // 检查是否有成功的任务记录
          const usage = usages.find(u => u.featureName === key);
          let hasSuccessfulTasks = false;
          
          if (usage && usage.details) {
            try {
              const details = JSON.parse(usage.details);
              
              // 处理两种数据格式：
              // 1. 新格式：{ tasks: [...], refunds: [...] }
              // 2. 旧格式：直接是任务数组 [...]
              let tasks = [];
              let refunds = [];
              
              if (details.tasks && Array.isArray(details.tasks)) {
                // 新格式
                tasks = details.tasks;
                refunds = details.refunds || [];
              } else if (Array.isArray(details)) {
                // 旧格式：直接是任务数组
                tasks = details;
                refunds = [];
              }
              
              if (tasks.length > 0) {
                // 检查是否有成功的任务（没有退款记录的任务）
                hasSuccessfulTasks = tasks.some(task => {
                  // 如果没有退款记录，或者退款记录中没有包含这个任务，则认为是成功的
                  if (!refunds || !Array.isArray(refunds)) {
                    return true; // 没有退款记录，任务是成功的
                  }
                  return !refunds.some(refund => refund.taskId === task.taskId);
                });
              }
            } catch (e) {
              console.error(`解析功能 ${key} 的详情失败:`, e);
            }
          }
          
          // 如果没有成功的任务，跳过显示
          if (!hasSuccessfulTasks) {
            console.log(`功能 ${key} 积分为0且无成功任务，跳过显示`);
            return;
          }
        }
        
        // 为多图转视频功能添加usageCount属性，用于前端统计
        const item = {
          name: stat.name,
          credits: stat.credits,
          percentage: totalCreditsUsed > 0 ? parseFloat(((stat.credits / totalCreditsUsed) * 100).toFixed(2)) : 0,
          color: colors[key] || 'rgb(107, 114, 128)' // 默认颜色
        };
        
        // 为所有功能添加使用次数属性
          item.usageCount = stat.count;
        
        // 记录日志
        if (key === 'DIGITAL_HUMAN_VIDEO') {
          console.log(`添加视频数字人使用次数: ${stat.count}`);
        } else if (key === 'MULTI_IMAGE_TO_VIDEO') {
          console.log(`添加多图转视频使用次数: ${stat.count}`);
        } else if (key === 'VIDEO_STYLE_REPAINT') {
          console.log(`添加视频风格重绘使用次数: ${stat.count}`);
        } else if (key === 'VIDEO_SUBTITLE_REMOVER') {
          console.log(`添加视频去除字幕使用次数: ${stat.count}`);
        } else if (key === 'VIRTUAL_SHOE_MODEL') {
          console.log(`添加鞋靴虚拟试穿使用次数: ${stat.count}, 积分: ${stat.credits}`);
        }
        
        featureUsage.push(item);
      }
    });
    
    // 按使用次数降序排序 (如果积分消费都是0，则按使用次数排序)
    if (totalCreditsUsed === 0) {
      featureUsage.sort((a, b) => {
        const statA = featureUsageStats[Object.keys(featureUsageStats).find(key => 
          featureUsageStats[key].name === a.name)];
        const statB = featureUsageStats[Object.keys(featureUsageStats).find(key => 
          featureUsageStats[key].name === b.name)];
        return statB.count - statA.count;
      });
    } else {
      // 按消费积分降序排序
      featureUsage.sort((a, b) => b.credits - a.credits);
    }
    
    // 验证步骤：确保总积分与各功能积分之和一致
    let sumOfFeatureCredits = 0;
    Object.keys(featureUsageStats).forEach(key => {
      const stat = featureUsageStats[key];
      if (stat && stat.credits > 0) {
        sumOfFeatureCredits += stat.credits;
        console.log(`功能 ${stat.name || key} 积分消费: ${stat.credits}`);
      }
    });
    console.log(`各功能积分之和: ${sumOfFeatureCredits}, 标准计算的总积分: ${totalCreditsUsed}`);
    
    // 如果存在差异，记录警告但仍使用calculateCorrectTotalCredits的结果
    if (Math.abs(sumOfFeatureCredits - totalCreditsUsed) > 0.01) {
      console.log(`警告：总积分与各功能积分之和不一致，差异: ${Math.abs(sumOfFeatureCredits - totalCreditsUsed)}`);
      console.log(`保持使用calculateCorrectTotalCredits计算的结果: ${totalCreditsUsed}`);
    }
    
    // 特别处理文生视频功能，确保其积分消费正确显示
    // 但是不要重复计算，因为我们已经在上面的计算中包含了文生视频功能的积分
    if (featureUsageStats['text-to-video'] && featureUsageStats['text-to-video'].credits > 0) {
      console.log(`文生视频功能积分消费: ${featureUsageStats['text-to-video'].credits}`);
      
      // 检查文生视频功能的积分是否已经包含在总积分中
      // 不再尝试添加文生视频功能的积分到总积分，因为这可能导致重复计算
      // 我们只需要确保在usageData中正确反映了文生视频功能的积分消费
      
      // 检查usageData中是否包含文生视频功能的积分
      let textToVideoInUsageData = false;
      const textToVideoCredits = featureUsageStats['text-to-video'].credits;
      
      // 遍历usageData，检查是否有与文生视频积分相等的值
      for (let i = 0; i < usageData.length; i++) {
        if (Math.abs(usageData[i] - textToVideoCredits) < 0.01) {
          textToVideoInUsageData = true;
          console.log(`文生视频功能积分 ${textToVideoCredits} 已包含在日期索引 ${i} 的usageData中`);
          break;
        }
      }
      
      if (!textToVideoInUsageData) {
        console.log(`文生视频功能积分 ${textToVideoCredits} 未包含在usageData中，但已在总积分中计算`);
      } else {
        console.log(`文生视频功能积分已包含在usageData中，无需额外处理`);
      }
    }
    
    // 确保refunds变量已定义，防止"refunds is not defined"错误
    let refunds = [];
    
    // 返回结果给客户端
    // 使用calculateCorrectTotalCredits函数作为唯一的积分计算方法
    const calculatedCredits = calculateCorrectTotalCredits(allTasks, allRefunds);
    console.log(`原始计算的积分消费: ${totalCreditsUsed}, 标准计算的积分消费: ${calculatedCredits}`);
    
    // 始终使用calculateCorrectTotalCredits计算的结果作为最终积分值
    totalCreditsUsed = calculatedCredits;
    
    // 生成按日期分布的图表数据
    const chartDataCalculated = generateChartData(dateLabels, totalCreditsUsed, allTasks.filter(task => 
      new Date(task.timestamp) >= startDate
    ));
    
    res.json({
      success: true,
      data: {
        summary: {
          totalCreditsUsed,
          totalAllTimeCreditsUsed,
          totalUsageCount,
          featureCount: Object.keys(featureUsageStats).length
        },
        chartData: {
          labels: dateLabels,
          data: chartDataCalculated
        },
        featureUsage,
        usageRecords,
        totalRecords: usageRecords.length
      }
    });
  } catch (error) {
    console.error('获取积分使用历史出错:', error);
    res.status(500).json({
      success: false,
      message: '服务器错误，无法获取积分使用历史',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

/**
 * 获取功能的本地化名称
 */
function getLocalFeatureName(featureName) {
  const featureNames = {
    'image-upscaler': '图像高清放大',
    'marketing-images': 'AI营销图生成',
    'cutout': '智能抠图',
    'translate': '图片翻译',
    'scene-generator': '场景图生成',
    'image-removal': '图像智能消除',
    'model-skin-changer': '模特换肤',
    'clothing-simulation': '模拟试衣',
    'text-to-video': '文生视频',
    'image-to-video': '图生视频',
    'IMAGE_EDIT': '指令编辑',
    'LOCAL_REDRAW': '局部重绘',
    'IMAGE_COLORIZATION': '图像上色',
    'image-expansion': '智能扩图',
    'VIRTUAL_SHOE_MODEL': '鞋靴虚拟试穿',
    'TEXT_TO_IMAGE': '文生图片',
    'IMAGE_SHARPENING': '模糊图片变清晰',
    'CLOTH_SEGMENTATION': '智能服饰分割',
    'GLOBAL_STYLE': '全局风格化',
    'VIRTUAL_MODEL_VTON': '智能虚拟模特试穿',
    'VIDEO_SUBTITLE_REMOVER': '视频去除字幕',
    'MULTI_IMAGE_TO_VIDEO': '多图转视频',
    'DIGITAL_HUMAN_VIDEO': '视频数字人',
    'VIDEO_STYLE_REPAINT': '视频风格重绘',
    'DIANTU': 'AI卡通定制',
    'amazon_video_script': '亚马逊广告视频脚本生成',
    'product_improvement_analysis': '选品的改款分析和建议',
    'amazon_brand_info': '品牌信息收集和总结',
    'amazon_brand_naming': '亚马逊品牌起名',
    'amazon_listing': '亚马逊Listing写作与优化',
    'amazon_search_term': '亚马逊后台搜索词',
    'amazon_review_analysis': '亚马逊客户评论分析',
    'amazon_consumer_insights': '亚马逊消费者洞察专家',
    'amazon_customer_email': '亚马逊客户邮件回复',
    'fba_claim_email': 'FBA索赔邮件',
    'amazon_review_generator': '亚马逊评论生成',
    'amazon_review_response': '亚马逊评论回复',
    'product_comparison': '产品对比',
    'amazon_post_creator': '创建亚马逊Post',
    'amazon_keyword_recommender': '亚马逊关键词推荐',
    'amazon_case_creator': '亚马逊客服case内容'
  };
  
  return featureNames[featureName] || featureName;
}

// 添加formatDate函数定义
function formatDate(date) {
  if (!date) return '';
  try {
    const d = new Date(date);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  } catch (e) {
    console.error('日期格式化错误:', e);
    return '';
  }
}

// 创建支付宝支付订单
router.post('/alipay/create', protect, async (req, res) => {
    try {
        const { amount } = req.body;
        
        if (!amount || isNaN(amount) || amount < 10) {
            return res.status(400).json({ success: false, message: '无效的充值金额' });
        }
        
        // 使用Sequelize ORM方式创建订单记录
        logger.info('开始创建订单', { amount, userId: req.user.id });
        const orderNumber = `AL${Date.now()}${Math.floor(Math.random() * 1000)}`;
        
        // 计算对应的人民币金额
        let price = 0;
        if (parseInt(amount) === 50) price = 9.9; // 🔧 修复：50积分对应9.9元
        else if (parseInt(amount) === 660) price = 99; // 🔧 修复：660积分对应99元
        else if (parseInt(amount) === 3069) price = 399; // 🔧 修复：3069积分对应399元
        else if (parseInt(amount) === 5445) price = 599; // 🔧 修复：5445积分对应599元
        else if (parseInt(amount) === 10000) price = 999; // 🔧 修复：10000积分对应999元
        else if (parseInt(amount) === 347) price = 59; // 🔧 修复：347积分对应59元
        else if (parseInt(amount) === 800) price = 99;
        else if (parseInt(amount) === 3980) price = 399;
        else if (parseInt(amount) === 6730) price = 599;
        else if (parseInt(amount) === 12500) price = 999;
        else if (parseInt(amount) === 350) price = 59;
        else price = Math.ceil(parseInt(amount) * 0.12); // 默认比例
        
        // 使用Sequelize ORM创建订单
        const order = await PaymentOrder.create({
            user_id: req.user.id,
            amount: parseInt(amount),
            price: price,
            status: 'pending',
            payment_method: 'alipay',
            order_number: orderNumber,
            qrcode_expire_time: new Date(Date.now() + 15 * 60 * 1000) // 二维码15分钟有效期
        });
        
        logger.info('订单创建成功', { 
            orderId: order.id, 
            orderNumber: order.order_number 
        });
        
        // 使用表单方式创建支付宝支付链接 - 这是最简单可靠的方式
        try {
            // 创建表单实例
            const formData = new AlipayFormData();
            // 设置返回格式为页面跳转格式
            formData.setMethod('get');
            
            // 设置支付页面回跳地址 - 使用自定义路由
            formData.addField('returnUrl', `${process.env.BASE_URL}/api/credits/alipay/return`);
            // 设置异步通知地址
            formData.addField('notifyUrl', `${process.env.BASE_URL}/api/credits/alipay/notify`);
            
            // 设置业务数据
            formData.addField('bizContent', JSON.stringify({
                out_trade_no: orderNumber,               // 订单号
                product_code: 'FAST_INSTANT_TRADE_PAY',  // 产品码
                total_amount: price.toFixed(2),          // 订单金额
                subject: `萤火AI积分充值-${amount}积分`,  // 订单标题
                body: `萤火AI积分充值-${amount}积分`,     // 订单描述
                timeout_express: '15m'                   // 设置订单超时时间为15分钟
            }));
            
            logger.info('准备调用支付宝支付接口', { 
                orderNumber, 
                price, 
                returnUrl: `${process.env.BASE_URL}/api/credits/alipay/return`,
                notifyUrl: `${process.env.BASE_URL}/api/credits/alipay/notify`
            });
            
            // 调用 SDK 生成支付链接
            const paymentUrl = await alipaySdk.exec(
                'alipay.trade.page.pay', // 统一下单接口
                {},                      // 无需额外参数
                { formData: formData }   // 传入表单参数
            );
            
            logger.info('支付宝支付链接生成成功', { 
                orderNumber, 
                paymentUrl: paymentUrl ? (paymentUrl.substring(0, 100) + '...') : '链接为空'
            });
            
            // 如果生成URL成功
            if (paymentUrl) {
                return res.json({
                    success: true,
                    data: {
                        orderId: order.id,
                        orderNumber: order.order_number,
                        paymentUrl: paymentUrl,
                        expireTime: order.qrcode_expire_time
                    }
                });
            } else {
                // 未能生成URL
                logger.error('无法生成支付宝支付链接', { orderNumber });
                await order.update({ status: 'failed' });
                
                return res.status(500).json({
                    success: false,
                    message: '生成支付链接失败，请稍后重试'
                });
            }
        } catch (sdkError) {
            logger.error('支付宝SDK调用失败', { 
                error: sdkError.message, 
                stack: sdkError.stack,
                userId: req.user.id,
                orderNumber
            });
            
            // 更新订单状态为失败
            await order.update({ status: 'failed' });
            
            return res.status(500).json({ 
                success: false, 
                message: '调用支付宝接口失败，请稍后重试', 
                error: sdkError.message 
            });
        }
    } catch (error) {
        logger.error('创建支付宝订单出错', { 
            error: error.message, 
            stack: error.stack,
            userId: req.user.id
        });
        res.status(500).json({ 
            success: false, 
            message: '创建支付订单失败，请稍后重试', 
            error: error.message 
        });
    }
});

// 支付宝支付结果同步回调接口
router.get('/alipay/return', async (req, res) => {
    try {
        const params = req.query;
        logger.info('收到支付宝同步回调', { 
            params: JSON.stringify(params),
            outTradeNo: params.out_trade_no,
            tradeNo: params.trade_no
        });
        
        // 如果包含了trade_no，表示支付可能已经成功
        if (params.trade_no && params.out_trade_no) {
            // 查询订单
            const order = await PaymentOrder.findOne({
                where: { order_number: params.out_trade_no }
            });
            
            if (order && order.status !== 'completed') {
                // 主动查询一次支付宝订单状态
                try {
                    const formData = new AlipayFormData();
                    formData.setMethod('get');
                    
                    formData.addField('bizContent', JSON.stringify({
                        out_trade_no: params.out_trade_no
                    }));
                    
                    const tradeQueryResult = await alipaySdk.exec(
                        'alipay.trade.query',
                        {},
                        { formData: formData }
                    );
                    
                    // 尝试解析查询结果
                    try {
                        const queryResponse = JSON.parse(tradeQueryResult);
                        
                        // 如果交易成功或交易完成
                        if (queryResponse.alipay_trade_query_response && 
                            (queryResponse.alipay_trade_query_response.trade_status === 'TRADE_SUCCESS' || 
                             queryResponse.alipay_trade_query_response.trade_status === 'TRADE_FINISHED')) {
                            
                            // 更新订单状态
                            order.status = 'completed';
                            order.transaction_id = params.trade_no || queryResponse.alipay_trade_query_response.trade_no;
                            order.payment_time = new Date();
                            await order.save();
                            
                            // 更新用户积分
                            const user = await User.findByPk(order.user_id);
                            if (user) {
                                user.credits = user.credits + order.amount;
                                user.lastRechargeTime = new Date();
                                await user.save();
                                
                                logger.info('同步回调: 用户积分已更新', { 
                                    userId: user.id, 
                                    credits: user.credits,
                                    amount: order.amount
                                });
                            }
                            
                            logger.info('同步回调: 订单已标记为完成', { 
                                orderNumber: order.order_number 
                            });
                        }
                    } catch (parseError) {
                        logger.warn('同步回调: 解析查询结果失败', { 
                            error: parseError.message 
                        });
                    }
                } catch (queryError) {
                    logger.warn('同步回调: 查询订单状态出错', { 
                        error: queryError.message 
                    });
                }
            }
        }
        
        // 无论处理结果如何，都重定向到结果页面，让前端页面继续查询处理
        res.redirect(`/credits-result.html?out_trade_no=${params.out_trade_no}&trade_no=${params.trade_no || ''}`);
    } catch (error) {
        logger.error('处理支付宝同步回调出错', { 
            error: error.message, 
            stack: error.stack,
            query: req.query
        });
        res.redirect('/credits-result.html?error=process_failed');
    }
});

// 查询支付宝订单状态
router.get('/alipay/query/:orderNumber', protect, async (req, res) => {
    try {
        const { orderNumber } = req.params;
        
        // 查询订单
        const order = await PaymentOrder.findOne({
            where: { 
                order_number: orderNumber,
                user_id: req.user.id
            }
        });
        
        if (!order) {
            return res.status(404).json({ success: false, message: '订单不存在' });
        }
        
        if (order.status === 'completed') {
            return res.json({
                success: true,
                data: {
                    status: 'completed',
                    message: '充值成功',
                    credits: order.amount
                }
            });
        }
        
        // 检查二维码是否过期
        const now = new Date();
        if (order.qrcode_expire_time && now > new Date(order.qrcode_expire_time)) {
            logger.info('订单二维码已过期', { orderNumber });
            return res.json({
                success: true,
                data: {
                    status: 'expired',
                    message: '支付二维码已过期，请重新发起支付'
                }
            });
        }
        
        // 尝试主动查询一次订单状态 - 使用AlipaySdk查询
        try {
            const formData = new AlipayFormData();
            formData.setMethod('get');
            
            formData.addField('bizContent', JSON.stringify({
                out_trade_no: orderNumber
            }));
            
            // 执行查询
            const tradeQueryResult = await alipaySdk.exec(
                'alipay.trade.query',
                {},
                { formData: formData }
            );
            
            // 尝试解析查询结果
            try {
                const queryResponse = JSON.parse(tradeQueryResult);
                logger.info('订单查询结果', { 
                    orderNumber,
                    tradeStatus: queryResponse.alipay_trade_query_response ? 
                        queryResponse.alipay_trade_query_response.trade_status : '未知'
                });
                
                // 如果交易成功或交易完成
                if (queryResponse.alipay_trade_query_response && 
                    (queryResponse.alipay_trade_query_response.trade_status === 'TRADE_SUCCESS' || 
                     queryResponse.alipay_trade_query_response.trade_status === 'TRADE_FINISHED')) {
                    
                    // 更新订单状态
                    order.status = 'completed';
                    order.transaction_id = queryResponse.alipay_trade_query_response.trade_no;
                    order.payment_time = new Date();
                    await order.save();
                    
                    // 更新用户积分
                    const user = await User.findByPk(order.user_id);
                    if (user) {
                        user.credits = user.credits + order.amount;
                        user.lastRechargeTime = new Date();
                        await user.save();
                        
                        logger.info('用户积分已更新', { 
                            userId: user.id, 
                            orderId: order.id, 
                            credits: user.credits
                        });
                    }
                    
                    return res.json({
                        success: true,
                        data: {
                            status: 'completed',
                            message: '充值成功',
                            credits: order.amount
                        }
                    });
                }
            } catch (parseError) {
                logger.warn('解析订单查询结果失败', { 
                    error: parseError.message, 
                    orderNumber 
                });
            }
        } catch (queryError) {
            logger.warn('主动查询订单状态出错', { 
                error: queryError.message, 
                orderNumber 
            });
        }
        
        // 支付宝支付主要依赖异步通知进行状态更新
        // 这里只返回处理中状态，由前端定期查询，后端通过异步通知更新订单状态
        return res.json({
            success: true,
            data: {
                status: 'pending',
                message: '订单处理中，请在支付宝完成支付后返回此页面查看结果'
            }
        });
    } catch (error) {
        logger.error('查询支付宝订单状态处理失败', { 
            error: error.message, 
            stack: error.stack,
            userId: req.user.id 
        });
        res.status(500).json({ success: false, message: '查询订单状态失败', error: error.message });
    }
});

/**
 * 支付宝退款
 * 文档参考: https://opendocs.alipay.com/open/270/105899?pathHash=d57664bf
 * 仅支持已完成的订单，按人民币金额退款并同步回退对应积分
 */
router.post('/alipay/refund', protect, async (req, res) => {
    try {
        const { orderNumber, refundAmount, reason } = req.body;
        if (!orderNumber) {
            return res.status(400).json({ success: false, message: '缺少订单号参数 orderNumber' });
        }
        
        // 查询订单（不限制用户ID），再做权限校验
        const order = await PaymentOrder.findOne({
            where: {
                order_number: orderNumber
            }
        });
        
        if (!order) {
            return res.status(404).json({ success: false, message: '订单不存在' });
        }
        
        // 权限检查：订单所属用户或管理员可以操作
        const isOrderOwner = order.user_id === req.user.id;
        const isAdmin = req.user.isAdmin || false;
        if (!isOrderOwner && !isAdmin) {
            return res.status(403).json({ success: false, message: '无权操作此订单' });
        }
        
        if (order.payment_method !== 'alipay') {
            return res.status(400).json({ success: false, message: '仅支持支付宝订单退款' });
        }
        
        if (order.status !== 'completed') {
            return res.status(400).json({ success: false, message: '只有已完成的订单可以退款' });
        }
        
        // 计算退款金额（人民币）和需回退的积分
        const targetRefundAmount = refundAmount ? parseFloat(refundAmount) : parseFloat(order.price);
        if (isNaN(targetRefundAmount) || targetRefundAmount <= 0) {
            return res.status(400).json({ success: false, message: '退款金额无效' });
        }
        if (targetRefundAmount > parseFloat(order.price)) {
            return res.status(400).json({ success: false, message: '退款金额不能大于支付金额' });
        }
        
        // 按比例回退积分（向上取整），保持人民币与积分的比例一致
        const refundCreditPortion = targetRefundAmount / parseFloat(order.price);
        const creditsToRevoke = Math.min(
            order.amount,
            Math.ceil(order.amount * refundCreditPortion)
        );
        
        // 检查用户积分是否足够回退
        const user = await User.findByPk(order.user_id);
        if (!user) {
            return res.status(404).json({ success: false, message: '用户不存在' });
        }
        if (user.credits < creditsToRevoke) {
            return res.status(400).json({
                success: false,
                message: '用户积分不足，无法完成退款（积分已被使用）',
                data: { userCredits: user.credits, requiredCredits: creditsToRevoke }
            });
        }
        
        // 调用支付宝退款接口
        const outRequestNo = `${orderNumber}-refund-${Date.now()}`;
        const bizContent = {
            out_trade_no: orderNumber,
            refund_amount: targetRefundAmount.toFixed(2),
            refund_reason: reason || '用户申请退款',
            out_request_no: outRequestNo
        };
        
        // 🔧 修复：bizContent 直接传对象，避免 JSON.stringify 导致 alipay-sdk 异常
        let refundResp = await alipaySdk.exec('alipay.trade.refund', {
            bizContent
        });
        
        // exec 可能返回字符串，需解析
        if (typeof refundResp === 'string') {
            try {
                refundResp = JSON.parse(refundResp);
            } catch (parseErr) {
                logger.error('支付宝退款结果解析失败', { parseErr: parseErr.message, raw: refundResp });
                return res.status(500).json({ success: false, message: '解析退款结果失败' });
            }
        }
        
        const refundResponse = refundResp.alipay_trade_refund_response || refundResp;
        if (!(refundResponse && refundResponse.code === '10000')) {
            logger.error('支付宝退款失败', { refundResponse });
            return res.status(500).json({
                success: false,
                message: refundResponse && refundResponse.sub_msg ? refundResponse.sub_msg : '支付宝退款失败'
            });
        }
        
        // 回退积分并更新订单状态
        user.credits = Math.max(0, user.credits - creditsToRevoke);
        await user.save();
        
        order.status = 'refunded';
        await order.save();
        
        logger.info('支付宝退款成功', {
            orderNumber,
            refundAmount: targetRefundAmount,
            creditsToRevoke,
            outRequestNo
        });
        
        return res.json({
            success: true,
            message: '退款成功',
            data: {
                orderNumber,
                refundAmount: targetRefundAmount,
                // ✅ 前端期望字段名 creditsRefunded
                creditsRefunded: creditsToRevoke,
                creditsReverted: creditsToRevoke, // 兼容旧字段
                alipayResponse: refundResponse
            }
        });
    } catch (error) {
        logger.error('处理支付宝退款出错', { error: error.message, stack: error.stack });
        return res.status(500).json({
            success: false,
            message: '服务器错误，退款失败',
            error: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
});

// 支付宝支付结果异步通知
router.post('/alipay/notify', async (req, res) => {
    try {
        const params = req.body;
        logger.info('收到支付宝异步通知', { 
            params: JSON.stringify(params),
            out_trade_no: params.out_trade_no, 
            trade_status: params.trade_status 
        });
        
        // 简单验证必要字段是否存在
        if (!params.out_trade_no || !params.trade_status) {
            logger.error('支付宝通知: 缺少必要字段', { params });
            return res.send('fail');
        }
        
        // 获取商户订单号
        const outTradeNo = params.out_trade_no;
        const tradeStatus = params.trade_status;
        
        // 查询订单
        const order = await PaymentOrder.findOne({
            where: { order_number: outTradeNo }
        });
        
        if (!order) {
            logger.error('支付宝通知: 订单不存在', { outTradeNo });
            return res.send('fail');
        }
        
        // 检查订单是否已处理
        if (order.status === 'completed') {
            logger.info('支付宝通知: 订单已处理', { outTradeNo });
            return res.send('success');
        }
        
        // 如果交易成功或完成
        if (tradeStatus === 'TRADE_SUCCESS' || tradeStatus === 'TRADE_FINISHED') {
            // 更新订单状态
            order.status = 'completed';
            order.transaction_id = params.trade_no;
            order.payment_time = new Date();
            await order.save();
            
            // 更新用户积分
            const user = await User.findByPk(order.user_id);
            if (user) {
                user.credits = user.credits + order.amount;
                user.lastRechargeTime = new Date();
                await user.save();
                
                logger.info('支付宝通知: 积分已更新', { 
                    userId: order.user_id, 
                    orderId: order.id, 
                    amount: order.amount, 
                    credits: user.credits
                });
            }
            
            logger.info('支付宝通知: 充值成功', { 
                userId: order.user_id, 
                orderId: order.id, 
                amount: order.amount, 
                tradeNo: params.trade_no 
            });
            
            // 向支付宝返回成功
            return res.send('success');
        } else {
            // 其他交易状态，记录日志
            logger.info('支付宝通知: 交易未完成', { 
                outTradeNo, 
                tradeStatus 
            });
            return res.send('success');
        }
    } catch (error) {
        logger.error('处理支付宝通知出错', { 
            error: error.message, 
            stack: error.stack,
            body: req.body
        });
        res.send('fail');
    }
});

// 充值积分 (测试用，实际应用中会通过支付宝回调)
router.post('/recharge', protect, async (req, res) => {
    try {
        const { amount, paymentMethod, transactionId } = req.body;
        
        if (!amount || isNaN(amount) || amount <= 0) {
            return res.status(400).json({ success: false, message: '无效的充值金额' });
        }
        
        // 开始事务
        await db.query('BEGIN');
        
        // 增加用户积分
        const result = await db.query(
            'UPDATE users SET credits = credits + $1, last_recharge_time = NOW() WHERE id = $2 RETURNING credits, last_recharge_time',
            [amount, req.user.id]
        );
        
        // 记录充值记录
        await db.query(
            'INSERT INTO recharge_records (user_id, amount, payment_method, transaction_id) VALUES ($1, $2, $3, $4)',
            [req.user.id, amount, paymentMethod, transactionId]
        );
        
        // 提交事务
        await db.query('COMMIT');
        
        logger.info('用户充值积分成功', { 
            userId: req.user.id, 
            amount, 
            method: paymentMethod, 
            transactionId 
        });
        
        res.json({
            success: true,
            message: '积分充值成功',
            data: {
                credits: result.rows[0].credits,
                lastRechargeTime: result.rows[0].last_recharge_time
            }
        });
    } catch (error) {
        // 回滚事务
        await db.query('ROLLBACK');
        
        logger.error('充值积分出错', { error: error.message, userId: req.user.id });
        res.status(500).json({ success: false, message: '充值积分失败', error: error.message });
    }
});

// 设置用户积分 (开发者权限)
router.post('/dev/set-credits', protect, checkDeveloper, async (req, res) => {
    try {
        const { amount } = req.body;
        
        if (!amount || isNaN(amount) || amount < 0) {
            return res.status(400).json({ success: false, message: '无效的积分数量' });
        }
        
        const result = await db.query(
            'UPDATE users SET credits = $1 WHERE id = $2 RETURNING credits',
            [amount, req.user.id]
        );
        
        logger.info('开发者设置积分', { userId: req.user.id, newAmount: amount });
        
        res.json({
            success: true,
            message: '积分设置成功',
            data: {
                credits: result.rows[0].credits
            }
        });
    } catch (error) {
        logger.error('设置积分出错', { error: error.message, userId: req.user.id });
        res.status(500).json({ success: false, message: '设置积分失败', error: error.message });
    }
});

// 重置功能使用次数 (开发者权限)
router.post('/dev/reset-usage', protect, checkDeveloper, async (req, res) => {
    try {
        const { featureName } = req.body;
        
        if (!featureName) {
            return res.status(400).json({ success: false, message: '未指定功能名称' });
        }
        
        let query;
        let params;
        
        if (featureName === 'all') {
            // 重置所有功能的使用记录
            query = `DELETE FROM feature_usage WHERE user_id = $1`;
            params = [req.user.id];
        } else {
            // 重置指定功能的使用记录
            query = `DELETE FROM feature_usage 
                     WHERE user_id = $1 AND feature_id = (SELECT id FROM features WHERE name = $2)`;
            params = [req.user.id, featureName];
        }
        
        await db.query(query, params);
        
        logger.info('开发者重置功能使用次数', { 
            userId: req.user.id, 
            featureName: featureName === 'all' ? '所有功能' : featureName 
        });
        
        res.json({
            success: true,
            message: featureName === 'all' ? '所有功能使用次数已重置' : `${featureName} 功能使用次数已重置`
        });
    } catch (error) {
        logger.error('重置功能使用次数出错', { error: error.message, userId: req.user.id });
        res.status(500).json({ success: false, message: '重置功能使用次数失败', error: error.message });
    }
});

module.exports = router;