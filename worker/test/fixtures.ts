import type { ChatEnv, KnowledgeBase, KnowledgeChunk } from '../src/types'

export const chunks: KnowledgeChunk[] = [
  {
    id: 'home-2',
    path: '/',
    title: 'Falah Naufal Zaki',
    section: 'About',
    priority: true,
    text: 'Falah Naufal Zaki is passionate about Software Engineering, Robotics, and Control Systems. He is currently focused on humanoid robotics motion programming and development using ROS2 and C++.'
  },
  {
    id: 'about-1',
    path: '/about',
    title: 'About',
    section: '',
    priority: true,
    text: 'Falah is an Electronics and Instrumentation student at Universitas Gadjah Mada. Currently focused on humanoid robotics motion programming with the Altair Gadjah Mada Robotic Team.'
  },
  {
    id: 'about-2',
    path: '/about',
    title: 'About',
    section: 'Education',
    text: 'Currently pursuing a degree in Electronics and Instrumentation at Universitas Gadjah Mada. Focus on robotics systems, embedded programming, and control systems.'
  },
  {
    id: 'about-3',
    path: '/about',
    title: 'About',
    section: 'Skills & Interests',
    text: 'Programming Languages: C++, Python, JavaScript. Robotics: Humanoid, ROS2, Raspberry Pi 5, Arduino, motion control, kinematics. Software: Autodesk Fusion, Blender, Arduino IDE.'
  },
  {
    id: 'projects-2',
    path: '/projects',
    title: 'Projects',
    section: 'Projects',
    text: 'Projects: lexciese.github.io is a personal portfolio website built with Astro. mobil-mobilan is a Python-based project for vehicle simulation. bmkg-earthquake-alert-esp32 integrates BMKG real-time earthquake data with an ESP32. welding-arm-aubo-i3 is a Python implementation for controlling the Aubo i3 robotic arm for welding applications.'
  },
  {
    id: 'links-2',
    path: '/links',
    title: 'Links',
    section: 'Professional',
    text: 'You can find Falah on these platforms: Email (mailto:falahnzk@gmail.com), LinkedIn (https://www.linkedin.com/in/falahnzk/), GitHub (https://github.com/lexciese), Instagram (https://www.instagram.com/lexciese/).'
  },
  {
    id: 'blog-2',
    path: '/blog/ros2-control',
    title: 'Learn ros2_control: from Definition to Implementation',
    section: 'ros2_control for everyone',
    text: 'ros2_control is a framework system developed in the ROS 2 ecosystem for elevating production speed and abstraction to any hardware system. The key concept is abstraction. Controller Manager and Resource Manager are core components.'
  }
]

export const knowledge: KnowledgeBase = {
  version: 1,
  generatedAt: '2026-12-30T00:00:00.000Z',
  chunks
}

export function makeEnv(overrides: Partial<ChatEnv> = {}): ChatEnv {
  return {
    AI: {
      run: async () => ({ response: 'unused' })
    },
    CHAT_RATE_LIMITER: {
      limit: async () => ({ success: true })
    },
    AI_MODEL: '@cf/meta/llama-3.2-3b-instruct',
    KNOWLEDGE_URLS: 'https://lexciese.github.io/chat-knowledge.json',
    ALLOWED_ORIGINS:
      'https://lexciese.github.io,https://falahnaufalzaki.web.app,https://falahnaufalzaki.firebaseapp.com,http://localhost:4321',
    ALLOWED_ORIGIN_PATTERNS: '',
    ...overrides
  }
}
