#!/usr/bin/env node
// 合成演示叙事，不代表真实访谈；只 INSERT，绝不更新或删除已有行。
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { SCOPE, getLevel } = require('../services/scoring');
const COVER = '/assets/default-poem-cover.svg';
const PERIODS = ['2026-06', '2026-07', '2026-08', '2026-09'];
// 固定名单防止后来新增的真实孩子被意外赋予合成经历。名单变化时先人工核对。
// 每组：姓名、ID、六月记录、七月记录、九月记录、诗题、五行诗。
const STORIES = [
['王一帆','stu-9bbda209','一起读《小房子》，她把窗边的树数了两遍，又用绿笔画出姥爷家门口的菜畦。离开前主动把书签夹到下次想读的那页。','折纸活动时把小房子的门做成能打开的样子。需留意：她说最近想妈妈，聊到离别就低头搓纸角；没有追问，陪她把门贴好。','她带来一张菜畦的新画，给每棵豆苗添了竹竿。讲故事时仍会停顿，但愿意让我听完，还把多出的一张书签留给同桌。','菜畦的窗','小房子的窗打开了\n豆苗沿着竹竿往上走\n绿色书签停在这一页\n我把没说完的故事\n留给明天坐在身边的人'],
['李佳伊','stu-8c76d833','读《猜猜我有多爱你》时，她把手臂伸得很直，笑着说还没有奶奶的围裙长。随后画了一只穿围裙的小兔，橡皮擦掉了半边耳朵。','用毛线给纸兔做围巾，她选了黄色。需留意：她问爸爸什么时候回来，说电话挂掉后觉得没人关心；先听她讲，再约好下次通话。','她给纸兔补齐两只耳朵，还画了装胡萝卜的口袋。今天愿意自己读最后一页，遇到不认识的字先圈起来，没有像上次那样合上书。','黄色围巾','纸兔藏好胡萝卜\n黄色围巾轻轻晃\n一个生字围成小圆圈\n我读慢一点\n故事也会等我'],
['王紫菡','stu-c21336d5','她挑了《昆虫记》的瓢虫插图，趴在桌边数翅膀上的斑点。画到触角时不满意，换了一张纸，最后保留了第一张不太对称的画。','在树下找瓢虫，只发现空叶壳。需留意：她说同学分组时常不叫她，觉得没人关心；一起想了向同伴发出观察邀请的说法。','她把三片不同形状的叶子夹进观察册，指给我看叶脉像小河。瓢虫还是没找到，不过她愿意把那幅不对称的画贴到封面上。','叶脉里的河','三片叶子躺进书里\n细细的河没有声音\n瓢虫还在别处旅行\n不对称的翅膀\n也能停在我的封面上'],
['曹立强','stu-229de194','陪他读《神笔马良》，他最想画一辆能装很多粮食的车。拿积木搭车时轮子总歪，试了三次才让车沿桌面走完一小段。','搭桥时主动挑最长的木条。需留意：他提到父亲在外地，担心每次离别后很久见不到；我们停下搭建，先听他把担心说完。','他给积木桥加了三角支架，能承住装豆子的纸杯。记录承重时漏写一次，自己翻回来补上，还提醒我不要把桥面压得太靠边。','桥上的豆子','三角架撑住小桥\n豆子在杯里轻轻响\n漏掉的一笔补回去了\n这条路不必一下走远\n先让今天稳稳过去'],
['崔铭硕','stu-6bcbc8d9','读航天图册时，他一直翻看月球车的轮子，拿瓶盖试着拼了四个。胶带贴歪后有些急，休息片刻才愿意重新对齐车轴。','试滚小车时不愿让别人碰，后来同意轮流计时。我们把每次滑行距离写在纸上，他发现轮轴歪一点就会跑向桌边，主动调了两次。','他把月球车停在灰色卡纸上，用面粉撒出浅浅的车辙。讲解时忘了一个零件名称，翻图册找到后又接着说，没有急着推倒作品。','纸上的月面','灰纸铺开一片月亮\n瓶盖走出浅浅车辙\n忘掉的名字藏在书里\n翻一页就找得到\n小车再向前一点'],
['张乐涵','stu-587a8b45','她带着旧彩笔读《花婆婆》，画了一片紫色鲁冰花。浅紫色快用完了，她先用水在纸角试色，发现淡淡的颜色也可以画远处的花。','做花朵拼贴时一直留着旁边的空位置。需留意：她想让妈妈回来一起贴花，提到离别就不再说话；先陪她选纸，没有催她讲。','她用剩下的紫纸剪出大小不同的花瓣，把空位置留成一条小路。今天先问旁边孩子想用什么颜色，最后两人一起收好了散落的纸屑。','紫花间的小路','浅紫慢慢淡下去\n远处的花仍然开着\n纸上留出一条小路\n有人从路那头走来\n带着另一盒彩笔'],
['周宇轩','stu-a6e2b249','他选读《青蛙和蟾蜍》的种子一章，把绿豆放进透明杯，每次浇水都想倒满。一起看了湿棉花后，才试着用小勺控制水量。','绿豆发芽后他量了两次高度，又擦掉第一次的数字。需留意：他说同学嫌他慢，不肯同组；我们练习先分好量尺和记数两件事。','豆苗有一片叶子发黄，他没有马上扔掉，先摸了摸棉花是不是太湿。换水后在杯子上做了记号，说要看看过两天叶子会不会舒展。','透明杯里的天气','杯壁贴着一个小记号\n豆苗把叶子慢慢展开\n黄的一片也留着\n我少添半勺水\n等它说自己的天气'],
['周成宇','stu-7aae2c20','陪他读《小黑鱼》，他用蓝色和黑色画了一群鱼，特意给最小的一条画大眼睛。涂到纸外时先遮住，后来愿意把水波接过去。','拼鱼群时他总把黑鱼放在角落。需留意：他说课间常一个人站着，觉得没人关心；一起试了邀请同伴给鱼群添一条鱼的开场。','他把黑鱼移到鱼群前面，给蓝色水波补了几条弯线。展示时声音不大，却愿意说明大眼睛是用来看路的，还等同伴说完才收画。','看路的眼睛','蓝色水波弯过去\n小黑鱼不再躲在角落\n一只眼睛望向前面\n身后的鱼慢慢跟上\n纸外也是海'],
['贾佳奇','de2aeca7','他翻《恐龙大陆》时最喜欢三角龙，边看边用黏土捏头上的角。身体比头小了很多，他笑着说像背书包，最后给它垫了厚脚掌。','给黏土龙做窝时把入口捏得很窄。需留意：他说爸爸出门后总怕再次离别，晚上想问又不敢问；先听他讲，约定把问题画下来。','他把龙窝入口放宽，捏了一只小龙并排放着。讲解时能说清三角龙吃植物，不过讲到腿的形状还要翻书，愿意保留不确定的地方。','龙窝的门','厚脚掌踩住软泥\n三只角朝向亮处\n窝门比昨天宽一点\n小龙挨着大龙坐\n叶子够它们分着吃'],
['麻东鑫','d618f5d2','给他念《好饿的毛毛虫》，他边听边指水果，最爱认橙子。用圆纸片贴虫身时粘住手指，洗过手后又回来添了两只不一样大的眼睛。','用海绵印毛毛虫，他总想把每个圆盖住。需留意：说起家里电话，他小声说想爸爸，怕下次离别；我陪他慢慢印，没有要求说完整。','他能按顺序摆出苹果、梨和橙子的图片，漏了一张又自己放回来。贴好的蝴蝶翅膀一边大一边小，他说小的一边也能扇风，抱着画笑。','不一样的翅膀','橙子滚到圆纸边\n毛毛虫吃饱睡着了\n一大一小两片翅膀\n扇出一点点风\n吹动我的小手指'],
['麻一漷','9ef8bbed','念《小蓝和小黄》时，他拿两块彩泥碰在一起，惊讶颜色变了。揉得太用力粘在桌上，慢慢刮起来后，给新颜色起名叫草地。','撕纸贴草地时他一直看门口。需留意：他说想跟妈妈走，担心离别后找不到她；先让他选坐的位置，再一起贴好一条回家的小路。','他把蓝纸和黄纸叠着举向窗边，看见绿色就招手让我看。拼贴里留了一个圆洞，说是给小蜗牛住的，结束前愿意自己把碎纸扫进盒里。','窗边的绿','蓝和黄挨在一起\n窗前就长出草地\n圆洞里住着小蜗牛\n慢慢伸出触角\n看我的手掌那么亮'],
['乔雨','stu-f10fca25','读《小王子》里照顾花的段落，他画了一只带盖的玻璃罩，问花会不会闷。我们拿透明杯罩住纸花，再留了一道能透气的缝。','折纸花时他做了两个罩子。需留意：他说家里通话常很短，挂断后觉得没人关心；我们写下下次最想分享的一件小事，不替他决定。','他在纸花旁添了一只小水壶，罩子不再盖严。分享时说照顾花也要让它晒太阳，随后把上次没折好的花瓣重新压平，没有换新纸。','留一道缝','纸花站在杯子旁\n小水壶装着想象的雨\n罩子留一道细缝\n阳光不用敲门\n就能进来坐一会儿'],
['王一笑','stu-896d9cd2','她选了《彩虹色的花》，每读到送出一片花瓣就挑一张彩纸。剪刀转弯不顺，先剪成了方角，后来把方角改作花瓣上的小牙齿。','做花瓣书签时她留了一片不给别人。需留意：她说朋友最近不等她放学，觉得没人关心；听完后商量先问问对方的放学安排。','她把留下的花瓣夹进自己的书，不再急着全送出去。今天用带牙齿的花瓣拼了一只小太阳，还能边剪边提醒自己把另一只手放远一点。','带牙齿的太阳','方角没有被扔掉\n它成了太阳的小牙齿\n花瓣夹住一页故事\n有一片留给自己\n也一样暖暖的'],
['王亦心','stu-35b6959c','一起读《安的种子》，她把三个小纸袋排成一行，认真问种子睡觉要不要盖被子。我们用湿纸巾做了窝，她在袋口画上小月亮。','照看纸巾上的种子，她发现一颗没动静就急着拆开。需留意：她担心妈妈很久不回来，聊到离别时眼圈发红；先停下观察陪她坐会儿。','她给发芽较慢的种子单独留了一格，没有再掰开看。观察表里有两天忘记画，她如实留白，今天补画的是新长出的细根，不是昨天的样子。','种子的空格','纸袋口挂一弯月亮\n细根在湿纸里醒来\n忘记的两天留着空格\n今天只画今天\n慢慢长也有位置'],
['崔艺馨','stu-83127a49','看《点》这本绘本，她起初只肯在纸上点一个红圆。把纸转了半圈后又添了黄色小点，说像厨房里的小米，最后给画起名叫早餐。','用棉签点画时她藏起一张沾脏的纸。需留意：她说同学笑她画得怪，分组也不叫她；先问她是否愿意保留，再一起找画里喜欢的部分。','她把那张沾脏的纸带回来，在灰点周围画了石头和溪水。介绍画面时仍不想站到最前面，但愿意坐在桌边，让两位同伴轮流看。','灰点旁的溪水','红圆落下一粒小米\n灰点靠着溪水坐\n纸上的石头不说话\n我把画转半圈\n又找到一个入口'],
['麻蕊','d5792385','念《月亮的味道》时，她把小动物卡片往高处叠，乌龟总被挤出去。换成宽纸板后能站住了，她摸着最上面的鼠耳朵说终于够到了。','她想给月亮涂草莓味，试着混了红色和白色。需留意：说到睡前故事，她说想妈妈又怕离别；先陪她涂完月亮，没有要求她继续回答。','她用宽纸板搭好动物梯子，愿意让同伴放最后一张小老鼠。月亮只涂了半边粉色，另一半留白，她说要等下次再想一种新的味道。','半个月亮','乌龟稳稳托住夜晚\n小老鼠举起尖鼻子\n半个月亮是草莓味\n另一半先留着\n等下次的故事来'],
['张成昊','6bfb9987','他带来《海底两万里》，聊的是鹦鹉螺号如何补充空气，不愿只复述情节。我们一起画舱室草图，算容量时漏了单位，他自己在旁边补上。','讨论科学社团分工时，他把设计图折起来。需留意：他说同学只让他抄数据，不听他的方案；先核对具体发生的事，再练习说明分工诉求。','他拿来改过的舱室图，把通风路线用虚线标出。模型仍有一处接不上，愿意先记下原因，下次再改；结束前主动把工具分格放回盒里。','虚线航道','纸上的船潜入深蓝\n虚线替空气寻找路\n接不上的地方先记下\n铅笔停在舱门边\n下一次仍能启航'],
['安勇','840d4628','读《苏东坡传》的选段，他更在意人物失意时怎样生活。聊完后拿手机拍了窗沿的光影，嫌第一张太乱，试着移动位置再拍，而不是加滤镜。','整理照片时他删了操场上的合影。需留意：说午休常被排除在球局外，觉得没人关心；先听清经过，商量由他选择是否请老师协助。','他把同一扇窗拍成三张不同时间的照片，给阴影写了简短说明。选片时保留了一张轻微模糊的，说那张能看见风吹窗帘的方向。','窗帘的方向','同一扇窗留住三次光\n影子挪过桌面\n模糊的一张没有删\n风从那里走过\n留下窗帘扬起的方向'],
['胡斌斌','14d536a0','翻《万物简史》青少版时，他问一天的影子为什么会变长。我们在院里给木杆描影，第一次忘了记时间，他主动在第二次观察旁标清时刻。','他做了影长表，却不愿拿回学校分享。需留意：他说被同学起外号，觉得没人关心；先听他讲具体场景，约定不未经同意公开这张表。','他带来新量的三组数据，发现其中一个数字很突兀，回想是杆子挪了位置。我们保留原数并加注原因，他说下次会先把底座固定好。','木杆的影子','影子在院里慢慢转身\n木杆守着自己的位置\n错开的数字旁添一行字\n不是所有偏差都要擦掉\n有时它告诉我风来过'],
['吴浩','b42a6db1','他读《踢拖踢拖小红鞋》时跟着节奏敲桌，快段总抢拍。换成拍膝盖后能听完一小段，最后用鞋盒做鼓，还给鼓面贴了两条胶带。','练鞋盒鼓时他敲得越来越快，听见别人先停就急。需留意：他说爸爸很少接电话，挂断后觉得没人关心；先放下鼓槌，让他讲完再继续。','他给鼓面画了三个圆，分别试出不同的轻响。合奏仍有一次抢拍，但能停下来等四拍再进，结束后还把松动的胶带重新按牢。','等四拍','鞋盒里藏着三种雨声\n鼓槌先在膝上歇一歇\n一二三四\n等到身旁的节奏\n再把自己的声音放进去'],
['陈曦','1f272bbd','她挑《田鼠阿佛》读，最喜欢收集颜色那几页。我们在窗边找了五种黄，她把浅黄叫作馒头色，写错字后愿意画个小馒头代替。','做颜色卡时她把蓝卡折起来。需留意：她说晚上想爸妈，想到离别就不想说话；我们允许蓝卡先空着，挑她愿意讲的馒头色继续。','她把五种黄色排成从浅到深的一列，蓝卡上新添了一朵云。介绍时用自己的名字称呼颜色，还愿意让同伴挑一张，听听对方会怎样命名。','收藏黄色','馒头色挨着麦穗色\n五张小卡排在窗前\n蓝色慢慢摊开\n一朵云先坐进去\n等一个新的名字'],
['郭奕宸','87291680','读《蚯蚓的日记》时，他发现日记里不是每天都写大事。我们看花盆边的泥土，他画了三条蚯蚓，怕画错节数，最后决定先记实际看见的样子。','观察盆土时他总问能不能把蚯蚓带走。需留意：他说同桌不愿和他玩，觉得没人关心；我们先把小动物送回土里，再练习表达想一起玩的心情。','他带来一页观察日记，只写了雨后泥土变软和一片新叶。今天愿意承认没看见蚯蚓，不再补画一条，还给花盆旁铺了纸防止泥水滴落。','雨后的日记','泥土把雨藏在里面\n新叶露出浅浅的绿\n今天没有看见蚯蚓\n空着的位置不着急\n明天再来轻轻翻页'],
['吴明洋','fa010a4f','陪他读《和甘伯伯去游河》，他把登船的动物画成一长队。折纸船时船底漏水，我们换了厚一点的纸，试着只放一枚小石子看看能漂多久。','纸船比赛时他的船先沉了，一度不愿再做。后来一起看湿透的位置，改折两层船底，他愿意把输掉的那只留下，比较两只船的不同。','他给新船画了红旗，先在水盆里轻放两枚石子，再补一枚就发现船沿变低。记录时写下三枚太多，主动把水擦干后才去拿新的纸。','红旗小船','红旗站在厚纸船上\n两枚石子安静坐好\n第三枚先留在岸边\n水面摇一摇\n小船知道自己的重量'],
['刘璐萱','e76f5dc1','读《团圆》时，她盯着汤圆里的硬币看了很久。我们用黏土搓圆子，她把一个捏成扁圆，笑着说像小月饼，给盘子边画了一圈细花。','她给黏土圆子做了三个小碗。需留意：说想让爸妈回来吃饭，想到离别就把碗收起来；先陪她摆好桌面，没有替她承诺回家的日期。','她带来画好的圆桌，把三个小碗都画上不同花纹。讲画时能说清每个人喜欢的口味，又给自己添了一把勺子，收尾时认真数齐黏土工具。','圆桌上的勺子','扁圆子睡在花边盘里\n三只小碗各有颜色\n圆桌空出一小块\n放下我的勺子\n也放下今天想说的话'],
['马明轩','stu-683729be','看《钱是什么》时，他问五元钱能买几种早餐。我们拿纸币卡摆小摊，他一开始只挑最贵的包子，算完发现还要留钱买水，重新排了一遍。','记零花钱时他把没买成的玩具写在背面。需留意：他说别人都有新文具，自己被笑过，觉得没人关心；先分清需要和想要，不评价家里的安排。','他带来一张三栏小账单，分别记买了什么、花了多少和还剩多少。找零有一次算反，借助硬币卡才改对，愿意先存两元再决定买不买贴纸。','两元的空位','纸摊上摆好热包子\n硬币卡一枚枚回家\n两元留在账单末尾\n不急着变成贴纸\n也能装着一个愿望'],
['彦妙','ee54f7ed','读《一园青菜成了精》时，她一边念一边给茄子配细细的腿。试做蔬菜印章，切面印得不匀，她没有扔纸，给浅色的地方添上小叶子。','准备蔬菜小戏时她不愿给角色配音。需留意：她说同伴笑过自己的口音，分组时被晾在一边；先让她选幕后工作，不勉强当众开口。','她拿着茄子纸偶，从桌沿后面说了两句台词，声音小却没有躲开。印得不匀的那张纸被做成舞台背景，她还给番茄角色添了一顶帽子。','桌沿的小舞台','茄子迈开细细的腿\n番茄戴好纸帽子\n浅色印痕长出叶子\n桌沿后传来两句话\n整座菜园都听见了'],
['崔心蕊','stu-1fc83b33','陪她读《大脚丫跳芭蕾》，她先画鞋子再画人物，怕脚太大把纸折住。我们把纸打开一起看，她试着给大鞋添了红带子，后来愿意保留下来。','试走彩带路线时她总让别人先。需留意：她说想妈妈，睡前会反复想到离别；先坐着听她说，再由她决定今天还要不要继续走彩带。','她给大鞋涂满红色，在人物脚下画了一条弯曲的彩带。分享时不再折住画纸，虽然没参加最后的表演，仍愿意坐在旁边替同伴数拍子。','大鞋的红带子','纸折痕慢慢展开\n大鞋系上红带子\n弯弯的路留在脚下\n我先替朋友数一拍\n自己的舞步不必赶'],
['王雨晗','stu-469e5f2d','她选《小种子》，跟着插图找被风带走的种子。用吸管吹纸屑时总吹得太远，换成轻轻呼气后能落进圆圈，她说像给种子找一个小院子。','给纸种子画院子，她把门画得很小。需留意：她说周末想父母，通话后觉得没人关心；我们写下想分享的种子故事，让她自己决定要不要读。','她把院门画宽，在旁边添了两朵高矮不同的花。吹纸种子时有一粒跑到圈外，她没有急着捡回，说那里也许能长出别的颜色，愿意试着等。','圈外的种子','吸管吹出轻轻的风\n纸种子落进小院\n还有一粒停在圈外\n门开宽一点\n花可以选自己的地方'],
['麻明美','b0007f01','念《逃家小兔》时，她给小兔画了一条很长的河，蓝笔快画出纸边才停住。一起用棉花贴云，她嫌手上黏，擦干净后回来补了半朵。','她给兔子做小船，想把船头折得很尖。需留意：说起妈妈外出，她担心再次离别，反复问什么时候来；先陪她折纸，不给不确定的日期。','她把上次半朵云补齐，给小船加了一面方帆。讲画时说河很长，船可以慢慢走；今天自己拿抹布擦掉胶水，还提醒我云下面有没干的地方。','半朵云的船','棉花把半朵云补齐\n方帆接住一点风\n长河绕过蓝色纸边\n小兔坐稳了\n慢慢走也看得见岸'],
['麻泽康','7e13bdac','他听《谁咬了我的大饼》时用手指沿着牙印比画，拿积木压黏土做不同缺口。第一次压太深断成两块，后来轻一点就能留下完整的一圈。','他把黏土饼摆成小摊，却不肯让别人挑。需留意：他说课间有人不让他加入，觉得没人关心；先陪他讲清经过，再试着问同伴想选哪一块。','他给每块黏土饼放了一张形状卡，能分清三角口和圆口。轮流挑选时仍想先拿最大的，提醒后愿意等同伴选完，把碎屑也捏成一小块。','饼上的缺口','圆口三角口排成队\n小摊上飘着想象的香\n最大的一块先放下\n碎屑团成新的圆\n也有自己的形状卡'],
['麻晚秋','970b8b6f','读《落叶跳舞》时，她找来黄叶和细树枝，想拼一个长裙子的人。叶尖容易折断，她换成从叶柄拿起，最后给人物贴了一双小小的绿鞋。','拼树叶伞时她把伞柄做得很长。需留意：她说想让爸爸来接，担心离别以后等很久；先陪她把伞放稳，听完她想一起走的那段路。','她把三片落叶拼成旋转的裙摆，绿鞋旁边留了两片碎叶。风一吹就散，她主动找透明胶固定，完成后把剩叶放回袋里，说下次还能做小鸟。','绿鞋的舞步','三片黄叶转一个圈\n绿鞋轻轻踩住纸面\n碎叶没有被扫走\n等下一阵风来\n它们还可以变成鸟'],
['麻博坤','65d95281','陪他读《警车出动》，他用空纸盒搭了路口，一直让所有车同时通过。我们放上红绿圆片轮流换色，他试了几次才记得让横向的车停下来。','路口游戏时他愿意当一次行人，却总想把红灯时间缩短。我们一起用手指数五下，等过两轮后，他主动给纸盒车画了斑马线，还提醒我不要压线。','他把路口拓成十字形，给拐弯的车留出空地。讲规则时漏了行人信号，回头看到纸人后自己补上，收玩具时按大小把纸盒套好，没有全塞在一起。','纸盒路口','红圆片亮在路中央\n纸人停在斑马线边\n数完五下再迈步\n拐弯处留一点空地\n小车也学着等一等'],
['麻雪颖','915fc2aa','她听《雪人》时一直问雪化了帽子去哪儿，拿白纸撕成小片贴雪地。胶水挤多了有些皱，她把皱的地方当成雪堆，又给雪人画了一条长围巾。','给雪人围巾加花纹，她选了一排小点。需留意：她说想妈妈，怕电话之后又是很久的离别；先陪她慢慢画点，允许今天不把围巾画满。','她把没画完的围巾补上条纹，雪地旁边新添一小片绿色。讲画时说天气变暖也可以留下帽子，还把剩下的白纸装好，准备下次贴一只白鸟。','留下的帽子','皱纸堆成浅浅的雪\n围巾添上新的条纹\n绿色从边上探出头\n雪人把帽子留下\n等一只白鸟来歇脚'],
['麻丹丹','261a7f11','念《棕色的熊，你在看什么》时，她愿意跟着指颜色，不太想完整重复句子。我们用彩纸贴一排动物，她把蓝马贴反了，转过纸看后开心地笑起来。','做动物颜色卡时她把蓝马留在最前面，试着给它配了一声轻轻的嘶鸣。剪圆眼睛还有点费劲，她接受先画圆再剪，终于剪出两只大小不同的眼睛。','她把蓝马转正，给背后添了一小块草地，愿意用自己的话介绍两张颜色卡。说到黄色鸭子时停了一下，看着卡片又接着讲，结束前自己数齐了彩笔。','蓝马转过身','蓝马从纸角转过身\n两只眼睛一大一小\n草地留下一块亮黄\n我停一下再说\n鸭子也没有游远']
];
function stableId(value) {
  const h = crypto.createHash('sha256').update('shiguang-demo-v1:' + value).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
function buildData(volunteerId = '2db7e6bb-ef7b-4a1e-8f1a-0f9375fdbae1') {
  const data = { students: [], growth_records: [], app_companion_logs: [], app_growth_poems: [], app_ai_plans: [] };
  STORIES.forEach(([name, id, june, july, september, title, poem], index) => {
    data.students.push({ id, name });
    const weak = index % 4;
    PERIODS.forEach((period, month) => {
      const scores = {}, subscores = {};
      Object.entries(SCOPE).forEach(([dim, spec], dimension) => {
        const base = dimension === weak ? 57 + index % 7 : 72 + (index * 3 + dimension * 2) % 8;
        // 短板在八月轻微回落，其余维度缓慢变化；九月仍高于六月。
        const steps = dimension === weak ? [0, 3, 1, 5] : [0, 2, 3, 5];
        const total = base + steps[month];
        scores[dim] = total;
        const weights = Array.from({ length: spec.keys.length }, (_, k) => 9 + (index + k * 2 + dimension + month) % 4);
        const sum = weights.reduce((a, b) => a + b, 0);
        const values = weights.map(w => Math.floor(total * w / sum));
        for (let k = 0, remaining = total - values.reduce((a, b) => a + b, 0); k < remaining; k++) values[k % values.length]++;
        subscores[dim] = Object.fromEntries(spec.keys.map((key, k) => [key, values[k]]));
      });
      const total = Math.round(Object.values(scores).reduce((a, b) => a + b, 0) / 4);
      data.growth_records.push({ id: stableId(`${id}:record:${period}`), student_id: id, period, ...scores, subscores, total_score: total, level: getLevel(total).label,
        comment_overall: [june, july, july, september][month],
        created_at: `${period}-28T08:30:00.000Z`, updated_at: `${period}-28T08:30:00.000Z` });
    });
    const logs = [june, july, september].map((content, i) => ({ id: stableId(`${id}:log:${i}`), student_id: id, volunteer_id: volunteerId,
      type: ['探访', '活动', '探访'][i], content, images: [], idempotency_key: `shiguang-demo-v1:${id}:${i}`,
      created_at: `2026-${['06', '07', '09'][i]}-${String(10 + index % 14).padStart(2, '0')}T07:30:00.000Z` }));
    data.app_companion_logs.push(...logs);
    const record = data.growth_records.at(-1);
    data.app_growth_poems.push({ id: stableId(`${id}:poem:2026-09`), student_id: id, period: '2026-09', title, content: poem, cover_url: COVER,
      created_by: volunteerId, created_at: '2026-09-29T08:00:00.000Z', sources: [
        { id: logs[2].id, type: 'log', period: logs[2].created_at.slice(0, 10), excerpt: [...september].slice(0, 40).join('') },
        { id: record.id, type: 'record', period: record.period, excerpt: [...record.comment_overall].slice(0, 40).join('') }
      ] });
    if (index < 10) {
      const goals = ['情绪表达与安全感', '审美观察与艺术表达', '消费选择与储蓄意识', '轮流协作与自我管理'];
      data.app_ai_plans.push({ id: stableId(`${id}:plan:2026-09`), student_id: id, volunteer_id: volunteerId, period: '2026-09', status: 'active',
        created_at: '2026-09-02T08:00:00.000Z', updated_at: '2026-09-25T08:00:00.000Z', items: [
          { text: `重看“${title}”对应的活动作品，请孩子挑一个愿意讲的细节`, goal: '倾听孩子自己的解释，不纠正其感受', minutes: 15 },
          { text: ['画两张心情卡，允许不解释其中一张', '用两种材料重做作品的一小部分', '用硬币卡为材料列一份五元预算', '两人轮流整理材料，各自选一件负责'][weak], goal: goals[weak], minutes: 20 },
          { text: '征得孩子同意后，与监护人交流本月一次具体变化，约定下次见面安排', goal: '提供稳定可预期的支持，不作无法兑现的承诺', minutes: 10 }
        ].map((item, k) => ({ id: stableId(`${id}:task:${k}`), ...item, done: k === 0 || (index % 3 === 0 && k === 1), done_at: k === 0 || (index % 3 === 0 && k === 1) ? '2026-09-25T08:00:00.000Z' : null })) });
    }
  });
  return data;
}
const TABLES = ['growth_records', 'app_companion_logs', 'app_growth_poems', 'app_ai_plans'];
function naturalKey(table, row) {
  return JSON.stringify([row.student_id, table === 'app_companion_logs' ? row.content : row.period]);
}
function missingRows(table, candidates, existing) {
  const keys = new Set(existing.map(row => naturalKey(table, row)));
  return candidates.filter(row => { const key = naturalKey(table, row); if (keys.has(key)) return false; keys.add(key); return true; });
}
// 只接受内容一致的真实来源；不修改候选诗或数据库行。
function resolvePoemSources(poems, demo, actual) {
  const conflicts = [], resolved = [];
  for (const poem of poems) {
    const sources = [], problems = [];
    for (const source of poem.sources || []) {
      const table = source.type === 'record' ? 'growth_records' : source.type === 'log' ? 'app_companion_logs' : null;
      const candidate = table && demo[table].find(r => r.id === source.id && r.student_id === poem.student_id);
      const matches = candidate ? actual[table].filter(r => naturalKey(table, r) === naturalKey(table, candidate)) : [];
      // 同一稳定主键的内容发生变化时，日志自然键也会变化，仍必须认作冲突。
      const idMatch = candidate && actual[table].find(r => r.id === candidate.id);
      if (idMatch && !matches.some(r => r.id === idMatch.id)) matches.push(idMatch);
      const contentKey = source.type === 'record' ? 'comment_overall' : 'content';
      if (!candidate || !matches.length || matches.some(r => r.student_id !== poem.student_id || r[contentKey] !== candidate[contentKey])) {
        problems.push({ type: source.type, expected_id: source.id, actual_ids: matches.map(r => r.id), reason: '来源缺失、归属不同或内容与演示预期不一致' });
      } else {
        sources.push({ ...source, id: matches[0].id });
      }
    }
    if (!sources.length && !problems.length) problems.push({ reason: '来源为空' });
    if (problems.length) conflicts.push({ status: 'conflict', student_id: poem.student_id,
      name: demo.students.find(s => s.id === poem.student_id)?.name, poem_id: poem.id, period: poem.period, reasons: problems });
    else resolved.push({ ...poem, sources });
  }
  return { poems: resolved, conflicts };
}
function verifyData(students, data, conflicts = []) {
  return students.map(student => {
    const records = data.growth_records.filter(r => r.student_id === student.id);
    const periods = new Set(records.map(r => r.period));
    const logs = data.app_companion_logs.filter(r => r.student_id === student.id).length;
    const poems = data.app_growth_poems.filter(r => r.student_id === student.id);
    const plans = data.app_ai_plans.filter(r => r.student_id === student.id);
    const demoErrors = conflicts.filter(c => c.student_id === student.id).map(c => `诗 ${c.poem_id} (${c.period}) 来源内容冲突（conflict）`);
    if (STORIES.slice(0, 10).some(s => s[1] === student.id)) {
      const targetPlans = plans.filter(p => p.period === '2026-09');
      if (!targetPlans.length) demoErrors.push('2026-09目标计划缺失');
      for (const plan of targetPlans) if (!Array.isArray(plan.items) || plan.items.length !== 3) demoErrors.push(`计划 ${plan.id} 必须有3项任务`);
    }
    for (const poem of poems) {
      if (!Array.isArray(poem.sources) || !poem.sources.length) {
        demoErrors.push(`诗 ${poem.id} 来源为空`);
        continue;
      }
      for (const source of poem.sources) {
        const table = source?.type === 'record' ? 'growth_records' : source?.type === 'log' ? 'app_companion_logs' : null;
        const actual = table && data[table].find(r => r.id === source.id);
        if (!actual || actual.student_id !== student.id) demoErrors.push(`诗 ${poem.id} 来源 ${source?.id} 缺失或不属于同一孩子`);
      }
    }
    // 本轮只验收目标四期，历史其他周期保持原样、不要求补齐子指标。
    for (const period of PERIODS) {
      const targetRecords = records.filter(r => r.period === period);
      if (!targetRecords.length) demoErrors.push(`${period} 成长记录缺失，无法验收子指标`);
      for (const record of targetRecords) {
        let subscores = record.subscores;
        if (typeof subscores === 'string') {
          try { subscores = JSON.parse(subscores); } catch { subscores = null; }
        }
        for (const [dim, spec] of Object.entries(SCOPE)) {
          const subs = subscores?.[dim];
          if (!subs || Array.isArray(subs) || Object.keys(subs).length !== spec.keys.length ||
              !spec.keys.every(k => Number.isFinite(subs[k]) && subs[k] >= 0 && subs[k] <= spec.perScore) ||
              spec.keys.reduce((sum, k) => sum + subs[k], 0) !== record[dim]) {
            demoErrors.push(`记录 ${record.id} (${period}) ${dim} 子指标须为${spec.keys.length}项且求和等于维度分`);
          }
        }
      }
    }
    return { name: student.name, student_id: student.id, records: records.length, periods: periods.size,
      target_periods: PERIODS.filter(p => periods.has(p)).length, logs, poems: poems.length, plans: plans.length,
      profileOk: PERIODS.every(p => periods.has(p)) && logs >= 3 && poems.length >= 1,
      demoOk: demoErrors.length === 0, demoErrors };
  });
}
async function readTable(db, table) {
  const all = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await db.from(table).select('*').order('id').range(offset, offset + 499);
    if (error) throw new Error(`${table}: ${error.message}`);
    all.push(...data);
    if (data.length < 500) return all;
  }
}
async function main() {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
  const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
  assert.ok(url && key, '缺少 Supabase 服务端配置；不回退本地数据库');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', COVER)), '封面文件不存在');
  // 本机进程互斥；远端同时补写仍依赖稳定主键解决竞争，不新增数据库约束。
  const lockPath = path.join(__dirname, '..', 'data', 'seed-demo-data.lock');
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  const lock = fs.openSync(lockPath, 'wx');
  try {
    const { createClient } = require('@supabase/supabase-js');
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (u, opts) => fetch(u, { ...opts, signal: AbortSignal.timeout(30000) }) } });
    const students = await readTable(db, 'growth_students');
    const expected = buildData();
    assert.equal(students.length, 34, '孩子数量变化，停止写入，请核对名单');
    assert.ok(students.every(s => expected.students.some(e => e.id === s.id && e.name === s.name)), '孩子名单变化，停止写入');
    const volunteers = await readTable(db, 'app_volunteers');
    const before = {};
    for (const table of TABLES) before[table] = await readTable(db, table);
    if (process.argv.includes('--verify-only')) {
      const { conflicts } = resolvePoemSources(expected.app_growth_poems, expected, before);
      const verification = verifyData(students, before, conflicts);
      const profileOk = verification.every(r => r.profileOk);
      const demoOk = verification.every(r => r.demoOk) && conflicts.length === 0;
      console.log(JSON.stringify({ readOnly: true, profileOk, demoOk, conflicts, verification }, null, 2));
      if (!profileOk || !demoOk) process.exitCode = 1;
      return;
    }
    const relations = await readTable(db, 'app_relations');
    const eligible = volunteers.filter(v => v.status === 'active' && ['admin', 'volunteer'].includes(v.role));
    // 优先已有管理账号；不创建虚假志愿者，也不修改权限或绑定关系。
    eligible.sort((a, b) => Number(b.role === 'admin') - Number(a.role === 'admin') || a.id.localeCompare(b.id));
    assert.ok(eligible.length, '找不到有效管理/志愿者账号，停止写入');
    const demo = buildData(eligible[0].id);
    for (const student of students) {
      const relation = relations.find(r => r.student_id === student.id && eligible.some(v => v.id === r.volunteer_id));
      const owner = relation?.volunteer_id || eligible[0].id;
      for (const table of ['app_companion_logs', 'app_ai_plans']) for (const row of demo[table].filter(r => r.student_id === student.id)) row.volunteer_id = owner;
      for (const row of demo.app_growth_poems.filter(r => r.student_id === student.id)) row.created_by = owner;
    }
    const initialSnapshot = structuredClone(before);
    console.log('执行前统计：', Object.fromEntries(TABLES.map(t => [t, before[t].length])));
    const pending = Object.fromEntries(TABLES.map(t => [t, missingRows(t, demo[t], before[t])]));
    const statistics = {};
    let conflicts = [];
    for (const table of TABLES) {
      if (table === 'app_growth_poems') {
        // 来源表写完后回读，再检查内容，避免用预期行掩盖远端竞争产生的冲突。
        const actual = { growth_records: await readTable(db, 'growth_records'), app_companion_logs: await readTable(db, 'app_companion_logs') };
        const resolved = resolvePoemSources(demo.app_growth_poems, demo, actual);
        conflicts = resolved.conflicts;
        pending[table] = missingRows(table, resolved.poems, before[table]);
      }
      let inserted = 0, raced = 0;
      for (const row of pending[table]) {
        const { error } = await db.from(table).insert(row);
        if (error) {
          if (error.code !== '23505') throw new Error(`${table} 写入失败（本表已新增${inserted}条，可安全重跑）：${error.message}`);
          const { data: existing, error: readError } = await db.from(table).select('*').eq('id', row.id).maybeSingle();
          if (readError || !existing || naturalKey(table, existing) !== naturalKey(table, row)) throw new Error(`${table} 主键冲突不属于同一业务记录，停止`);
          raced++;
        } else inserted++;
      }
      const conflict = table === 'app_growth_poems' ? conflicts.filter(c => !before[table].some(r => r.student_id === c.student_id && r.period === c.period)).length : 0;
      statistics[table] = { before: before[table].length, inserted, conflict, skipped: demo[table].length - pending[table].length - conflict + raced };
      console.log(`${table}：新增 ${inserted}，跳过 ${statistics[table].skipped}`);
    }
    const after = {};
    for (const table of TABLES) {
      after[table] = await readTable(db, table);
      statistics[table].after = after[table].length;
      for (const old of initialSnapshot[table]) assert.deepEqual(after[table].find(r => r.id === old.id), old, `${table} 原记录发生变化`);
    }
    const verification = verifyData(students, after, conflicts);
    const profileOk = verification.every(r => r.profileOk);
    const demoOk = verification.every(r => r.demoOk) && conflicts.length === 0;
    const report = { generated_at: new Date().toISOString(), synthetic: true, statistics, conflicts, profileOk, demoOk, verification,
      notes: ['演示叙事并非真实访谈。', '子指标为贡献分，心理5项各0–20，其他4项各0–25；四维分55–88。', '已有数据不修改；名单固定；自然键为孩子+周期，日志为孩子+内容。', '只验证本脚本未改变已有行；不修改志愿者账号、角色或绑定。'] };
    const reportPath = path.join(__dirname, '..', 'data', 'seed-demo-data-report.json');
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
    console.log('执行后统计：', Object.fromEntries(TABLES.map(t => [t, after[t].length])));
    console.table(verification);
    console.log(`profileOk（最低档案完整性）：${profileOk}；demoOk（本轮演示验收）：${demoOk}`);
    for (const row of verification.filter(r => !r.demoOk)) console.log(`${row.name} (${row.student_id})：${row.demoErrors.join('；')}`);
    for (const conflict of conflicts) console.log(`conflict：${conflict.name} (${conflict.student_id}) ${conflict.period} 诗来源冲突，保留已有数据`);
    console.log('分组验收报告：data/seed-demo-data-report.json');
    if (!profileOk || !demoOk) process.exitCode = 1;
  } finally {
    fs.closeSync(lock);
    fs.unlinkSync(lockPath);
  }
}
if (require.main === module) main().catch(error => { console.error('补数中止：', error.message); process.exitCode = 1; });
module.exports = { buildData, missingRows, resolvePoemSources, verifyData };
