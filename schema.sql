-- ============================================================================
-- FLUENZLY — MySQL / phpMyAdmin Production Schema
-- Import this file directly in phpMyAdmin -> Import -> Go
-- ============================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  google_sub VARCHAR(255) UNIQUE NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NULL,
  name VARCHAR(255) NOT NULL,
  picture VARCHAR(512) NULL,
  instagram_handle VARCHAR(120) NULL,
  bio TEXT NULL,
  city VARCHAR(120) NOT NULL DEFAULT 'Kolkata',
  role VARCHAR(40) NOT NULL DEFAULT 'creator',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS creators (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  name VARCHAR(255) NOT NULL,
  handle VARCHAR(120) UNIQUE NOT NULL,
  niche VARCHAR(120) NOT NULL,
  language VARCHAR(80) NOT NULL,
  city VARCHAR(120) NOT NULL DEFAULT 'Kolkata',
  followers INT NOT NULL DEFAULT 0,
  avg_views INT NOT NULL DEFAULT 0,
  rate_reel INT NOT NULL,
  completed_deals INT NOT NULL DEFAULT 0,
  rating DECIMAL(3,1) NOT NULL DEFAULT 4.8,
  upi_id VARCHAR(255) NULL,
  status VARCHAR(60) NOT NULL DEFAULT 'Pending Review',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_creators_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS brands (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(255) UNIQUE NOT NULL,
  industry VARCHAR(120) NOT NULL,
  city VARCHAR(120) NOT NULL DEFAULT 'Kolkata',
  genuinity_score INT NOT NULL DEFAULT 95,
  verified TINYINT(1) NOT NULL DEFAULT 1,
  completed_campaigns INT NOT NULL DEFAULT 0,
  total_paid_inr INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS campaigns (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  brand_name VARCHAR(255) NOT NULL,
  contact_email VARCHAR(255) NOT NULL,
  niche VARCHAR(120) NOT NULL,
  creator_budget INT NOT NULL,
  management_fee INT NOT NULL,
  total_estimate INT NOT NULL,
  brief TEXT NOT NULL,
  status VARCHAR(60) NOT NULL DEFAULT 'New Brief',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_campaigns_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS campaign_applications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  campaign_id INT NOT NULL,
  creator_user_id INT NOT NULL,
  creator_name VARCHAR(255) NOT NULL,
  creator_handle VARCHAR(120) NULL,
  status VARCHAR(60) NOT NULL DEFAULT 'Applied',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_app_campaign_creator (campaign_id, creator_user_id),
  CONSTRAINT fk_app_campaign FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE,
  CONSTRAINT fk_app_user FOREIGN KEY (creator_user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS shortlists (
  id INT AUTO_INCREMENT PRIMARY KEY,
  brand_user_id INT NOT NULL,
  creator_id INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_shortlist (brand_user_id, creator_id),
  CONSTRAINT fk_shortlist_user FOREIGN KEY (brand_user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_shortlist_creator FOREIGN KEY (creator_id) REFERENCES creators(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS chat_messages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  room_id VARCHAR(120) NOT NULL DEFAULT 'kolkata-general',
  sender_id INT NOT NULL,
  sender_name VARCHAR(255) NOT NULL,
  sender_role VARCHAR(40) NOT NULL,
  message TEXT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_chat_user FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS pitches (
  id INT AUTO_INCREMENT PRIMARY KEY,
  sender_user_id INT NOT NULL,
  sender_name VARCHAR(255) NOT NULL,
  sender_role VARCHAR(40) NOT NULL,
  target_type VARCHAR(40) NOT NULL,
  target_name VARCHAR(255) NOT NULL,
  niche VARCHAR(120) NOT NULL,
  proposed_budget INT NOT NULL,
  deliverables VARCHAR(255) NOT NULL,
  pitch_message TEXT NOT NULL,
  status VARCHAR(60) NOT NULL DEFAULT 'Pending',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_pitch_user FOREIGN KEY (sender_user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS feed_posts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  author_user_id INT NOT NULL,
  author_name VARCHAR(255) NOT NULL,
  author_handle VARCHAR(120) NULL,
  author_role VARCHAR(40) NOT NULL,
  caption TEXT NOT NULL,
  media_url VARCHAR(1024) NULL,
  niche VARCHAR(120) NOT NULL DEFAULT 'Lifestyle',
  aspect_ratio VARCHAR(20) NOT NULL DEFAULT '4:5',
  is_success_story TINYINT(1) NOT NULL DEFAULT 0,
  brand_name VARCHAR(255) NULL,
  deal_value INT NOT NULL DEFAULT 0,
  roi_metric VARCHAR(255) NULL,
  creator_rating DECIMAL(3,1) NULL,
  brand_genuinity INT NULL,
  likes_count INT NOT NULL DEFAULT 0,
  shares_count INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_feed_user FOREIGN KEY (author_user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS post_likes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  post_id INT NOT NULL,
  user_id INT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_post_like (post_id, user_id),
  CONSTRAINT fk_like_post FOREIGN KEY (post_id) REFERENCES feed_posts(id) ON DELETE CASCADE,
  CONSTRAINT fk_like_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS milestones (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tier_name VARCHAR(120) UNIQUE NOT NULL,
  min_deals INT NOT NULL,
  min_volume_inr INT NOT NULL,
  commission_cut_percent INT NOT NULL,
  perk_summary VARCHAR(255) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS deals (
  id INT AUTO_INCREMENT PRIMARY KEY,
  brand_name VARCHAR(255) NOT NULL,
  creator_name VARCHAR(255) NOT NULL,
  creator_handle VARCHAR(120) NOT NULL,
  niche VARCHAR(120) NOT NULL,
  deal_budget INT NOT NULL,
  agency_cut_percent INT NOT NULL DEFAULT 20,
  agency_fee_inr INT NOT NULL,
  creator_payout_inr INT NOT NULL,
  deliverables VARCHAR(255) NOT NULL,
  stage VARCHAR(60) NOT NULL DEFAULT 'Proposed',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS brand_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  brand_name VARCHAR(255) NOT NULL,
  contact_email VARCHAR(255) NOT NULL,
  collab_goal VARCHAR(255) NOT NULL,
  target_reach VARCHAR(120) NOT NULL,
  budget_inr INT NOT NULL,
  niche VARCHAR(120) NOT NULL,
  message TEXT NOT NULL,
  status VARCHAR(60) NOT NULL DEFAULT 'New Inquiry',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Seed Milestone Tiers
INSERT IGNORE INTO milestones (tier_name, min_deals, min_volume_inr, commission_cut_percent, perk_summary) VALUES
  ('Starter Tier', 0, 0, 20, 'Standard 20% Fluenzly agency management fee'),
  ('Silver Milestone', 5, 100000, 15, '5+ Deals or ₹1L+ volume -> Fee drops to 15%'),
  ('Gold Milestone', 10, 250000, 12, '10+ Deals or ₹2.5L+ volume -> Fee drops to 12%'),
  ('Founding 25 Elite', 15, 500000, 10, '15+ Deals or ₹5L+ volume -> Half-fee 10% VIP cut');

-- Seed Verified Kolkata Brands
INSERT IGNORE INTO brands (name, industry, city, genuinity_score, verified, completed_campaigns, total_paid_inr) VALUES
  ('Sienna Cafe & Roastery', 'Food & Cafes', 'Kolkata', 98, 1, 6, 240000),
  ('Kalyani Heritage Jewels', 'Fashion & Jewellery', 'Kolkata', 96, 1, 4, 310000),
  ('GadgetBay Park Street', 'Tech & Gadgets', 'Kolkata', 94, 1, 5, 285000),
  ('Ballygunge Looms', 'Fashion & Jewellery', 'Kolkata', 95, 1, 3, 145000),
  ('Salt Lake Roast & Brew', 'Lifestyle', 'Kolkata', 92, 1, 2, 75000);

SET FOREIGN_KEY_CHECKS = 1;
