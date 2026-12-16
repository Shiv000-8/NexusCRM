-- ============================================================================
-- NexusCRM Enterprise - Complete MySQL 8.0+ Database Schema & Sample Dataset
-- ============================================================================
-- Normalized 3NF Relational Schema with Foreign Keys, Indexes, Timestamps,
-- and Realistic Multi-Month Sample Records for Immediate BI Analytics.
-- ============================================================================

CREATE DATABASE IF NOT EXISTS `nexus_crm`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `nexus_crm`;

SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS `notes`;
DROP TABLE IF EXISTS `activities`;
DROP TABLE IF EXISTS `tasks`;
DROP TABLE IF EXISTS `leads`;
DROP TABLE IF EXISTS `deals`;
DROP TABLE IF EXISTS `contacts`;
DROP TABLE IF EXISTS `companies`;
DROP TABLE IF EXISTS `crm_settings`;
DROP TABLE IF EXISTS `users`;

SET FOREIGN_KEY_CHECKS = 1;

-- ----------------------------------------------------------------------------
-- 1. USERS TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE `users` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `full_name` VARCHAR(120) NOT NULL,
    `email` VARCHAR(160) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `role` ENUM('Admin', 'Sales Manager', 'Account Executive', 'SDR') NOT NULL DEFAULT 'Account Executive',
    `avatar_color` VARCHAR(20) NOT NULL DEFAULT '#4f46e5',
    `is_active` TINYINT(1) NOT NULL DEFAULT 1,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_users_email` (`email`),
    KEY `idx_users_role` (`role`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 2. COMPANIES TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE `companies` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(160) NOT NULL,
    `industry` VARCHAR(100) NOT NULL DEFAULT 'Technology',
    `website` VARCHAR(255) NULL,
    `phone` VARCHAR(40) NULL,
    `email` VARCHAR(160) NULL,
    `address` VARCHAR(255) NULL,
    `city` VARCHAR(100) NULL,
    `country` VARCHAR(100) NULL DEFAULT 'United States',
    `annual_revenue` DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
    `employee_count` INT UNSIGNED NOT NULL DEFAULT 0,
    `description` TEXT NULL,
    `owner_id` INT UNSIGNED NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    KEY `idx_companies_name` (`name`),
    KEY `idx_companies_industry` (`industry`),
    KEY `idx_companies_owner` (`owner_id`),
    CONSTRAINT `fk_companies_owner` FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 3. CONTACTS TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE `contacts` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `first_name` VARCHAR(80) NOT NULL,
    `last_name` VARCHAR(80) NOT NULL,
    `email` VARCHAR(160) NOT NULL,
    `phone` VARCHAR(40) NULL,
    `job_title` VARCHAR(120) NULL,
    `company_id` INT UNSIGNED NULL,
    `address` VARCHAR(255) NULL,
    `city` VARCHAR(100) NULL,
    `status` ENUM('Active', 'Inactive', 'VIP') NOT NULL DEFAULT 'Active',
    `notes` TEXT NULL,
    `owner_id` INT UNSIGNED NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_contacts_email` (`email`),
    KEY `idx_contacts_name` (`last_name`, `first_name`),
    KEY `idx_contacts_company` (`company_id`),
    KEY `idx_contacts_status` (`status`),
    KEY `idx_contacts_created` (`created_at`),
    CONSTRAINT `fk_contacts_company` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `fk_contacts_owner` FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 4. DEALS / OPPORTUNITIES TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE `deals` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `title` VARCHAR(180) NOT NULL,
    `company_id` INT UNSIGNED NULL,
    `contact_id` INT UNSIGNED NULL,
    `owner_id` INT UNSIGNED NULL,
    `value` DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
    `stage` ENUM('New', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost') NOT NULL DEFAULT 'New',
    `probability` TINYINT UNSIGNED NOT NULL DEFAULT 20,
    `expected_close_date` DATE NULL,
    `closed_at` DATETIME NULL,
    `lost_reason` VARCHAR(255) NULL,
    `description` TEXT NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    KEY `idx_deals_stage` (`stage`),
    KEY `idx_deals_company` (`company_id`),
    KEY `idx_deals_contact` (`contact_id`),
    KEY `idx_deals_close_date` (`expected_close_date`),
    KEY `idx_deals_created` (`created_at`),
    KEY `idx_deals_closed_at` (`closed_at`),
    CONSTRAINT `fk_deals_company` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `fk_deals_contact` FOREIGN KEY (`contact_id`) REFERENCES `contacts` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `fk_deals_owner` FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 5. LEADS TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE `leads` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `first_name` VARCHAR(80) NOT NULL,
    `last_name` VARCHAR(80) NOT NULL,
    `email` VARCHAR(160) NOT NULL,
    `phone` VARCHAR(40) NULL,
    `company_name` VARCHAR(160) NULL,
    `job_title` VARCHAR(120) NULL,
    `source` ENUM('Website', 'Referral', 'LinkedIn', 'Cold Outreach', 'Trade Show', 'Paid Ads', 'Partner') NOT NULL DEFAULT 'Website',
    `status` ENUM('New', 'Contacted', 'Qualified', 'Unqualified', 'Converted') NOT NULL DEFAULT 'New',
    `priority` ENUM('Low', 'Medium', 'High', 'Urgent') NOT NULL DEFAULT 'Medium',
    `estimated_value` DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
    `assigned_to` INT UNSIGNED NULL,
    `converted_contact_id` INT UNSIGNED NULL,
    `converted_deal_id` INT UNSIGNED NULL,
    `converted_at` DATETIME NULL,
    `notes` TEXT NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uq_leads_email` (`email`),
    KEY `idx_leads_status` (`status`),
    KEY `idx_leads_source` (`source`),
    KEY `idx_leads_priority` (`priority`),
    KEY `idx_leads_assigned` (`assigned_to`),
    KEY `idx_leads_created` (`created_at`),
    CONSTRAINT `fk_leads_assigned` FOREIGN KEY (`assigned_to`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `fk_leads_contact` FOREIGN KEY (`converted_contact_id`) REFERENCES `contacts` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `fk_leads_deal` FOREIGN KEY (`converted_deal_id`) REFERENCES `deals` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 6. TASKS TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE `tasks` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `title` VARCHAR(200) NOT NULL,
    `description` TEXT NULL,
    `due_date` DATETIME NOT NULL,
    `priority` ENUM('Low', 'Medium', 'High', 'Urgent') NOT NULL DEFAULT 'Medium',
    `status` ENUM('Pending', 'In Progress', 'Completed') NOT NULL DEFAULT 'Pending',
    `assigned_to` INT UNSIGNED NULL,
    `contact_id` INT UNSIGNED NULL,
    `company_id` INT UNSIGNED NULL,
    `deal_id` INT UNSIGNED NULL,
    `completed_at` DATETIME NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    KEY `idx_tasks_status` (`status`),
    KEY `idx_tasks_due_date` (`due_date`),
    KEY `idx_tasks_priority` (`priority`),
    KEY `idx_tasks_assigned` (`assigned_to`),
    CONSTRAINT `fk_tasks_assigned` FOREIGN KEY (`assigned_to`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `fk_tasks_contact` FOREIGN KEY (`contact_id`) REFERENCES `contacts` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `fk_tasks_company` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `fk_tasks_deal` FOREIGN KEY (`deal_id`) REFERENCES `deals` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 7. ACTIVITIES TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE `activities` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `activity_type` ENUM('Call', 'Meeting', 'Email', 'Demo', 'Follow-up') NOT NULL DEFAULT 'Call',
    `subject` VARCHAR(200) NOT NULL,
    `description` TEXT NULL,
    `activity_date` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `duration_minutes` INT UNSIGNED NOT NULL DEFAULT 30,
    `outcome` VARCHAR(120) NULL,
    `contact_id` INT UNSIGNED NULL,
    `company_id` INT UNSIGNED NULL,
    `deal_id` INT UNSIGNED NULL,
    `user_id` INT UNSIGNED NULL,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    KEY `idx_activities_type` (`activity_type`),
    KEY `idx_activities_date` (`activity_date`),
    KEY `idx_activities_contact` (`contact_id`),
    KEY `idx_activities_company` (`company_id`),
    KEY `idx_activities_deal` (`deal_id`),
    CONSTRAINT `fk_activities_contact` FOREIGN KEY (`contact_id`) REFERENCES `contacts` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `fk_activities_company` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `fk_activities_deal` FOREIGN KEY (`deal_id`) REFERENCES `deals` (`id`) ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT `fk_activities_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 8. NOTES TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE `notes` (
    `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    `title` VARCHAR(180) NULL,
    `content` TEXT NOT NULL,
    `contact_id` INT UNSIGNED NULL,
    `company_id` INT UNSIGNED NULL,
    `deal_id` INT UNSIGNED NULL,
    `user_id` INT UNSIGNED NULL,
    `is_pinned` TINYINT(1) NOT NULL DEFAULT 0,
    `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    KEY `idx_notes_contact` (`contact_id`),
    KEY `idx_notes_company` (`company_id`),
    KEY `idx_notes_deal` (`deal_id`),
    KEY `idx_notes_created` (`created_at`),
    CONSTRAINT `fk_notes_contact` FOREIGN KEY (`contact_id`) REFERENCES `contacts` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_notes_company` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_notes_deal` FOREIGN KEY (`deal_id`) REFERENCES `deals` (`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT `fk_notes_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 9. WORKSPACE SETTINGS TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE `crm_settings` (
    `setting_key` VARCHAR(80) NOT NULL,
    `setting_value` VARCHAR(255) NOT NULL,
    `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`setting_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================================
-- SAMPLE DATA SEEDING (Relative Dates Ensure Fresh Metrics on First Launch)
-- ============================================================================

INSERT INTO `users` (`id`, `full_name`, `email`, `password_hash`, `role`, `avatar_color`, `is_active`, `created_at`) VALUES
(1, 'Goransh', 'Goransh@nexuscrm.io', 'scrypt:32768:8:1$GoranshCRM2026AB$52109e5b98b4f1f127ebcdec663c2cdca7ee5d33bf4a793d043f172c53035b324ee888ed8c887e99766858b22f42c0e4739a0ce1f97d809a901ec6a865e2f391', 'Admin', '#4f46e5', 1, DATE_SUB(NOW(), INTERVAL 320 DAY)),
(2, 'Elena Rostova', 'elena.rostova@nexuscrm.io', 'scrypt:32768:8:1$vR3FvDeIvrzYIN7i$797423c7f57cca9ddd2618e57da5d5a2215b99f239f923141b97756324a33d6050e3c939673c3e9239fab25aad47536100d821931f9a97c21ba3aad09ae88a83', 'Sales Manager', '#0ea5e9', 1, DATE_SUB(NOW(), INTERVAL 290 DAY)),
(3, 'Marcus Vance', 'marcus.vance@nexuscrm.io', 'scrypt:32768:8:1$vR3FvDeIvrzYIN7i$797423c7f57cca9ddd2618e57da5d5a2215b99f239f923141b97756324a33d6050e3c939673c3e9239fab25aad47536100d821931f9a97c21ba3aad09ae88a83', 'Account Executive', '#10b981', 1, DATE_SUB(NOW(), INTERVAL 240 DAY)),
(4, 'Priya Nair', 'priya.nair@nexuscrm.io', 'scrypt:32768:8:1$vR3FvDeIvrzYIN7i$797423c7f57cca9ddd2618e57da5d5a2215b99f239f923141b97756324a33d6050e3c939673c3e9239fab25aad47536100d821931f9a97c21ba3aad09ae88a83', 'SDR', '#f59e0b', 1, DATE_SUB(NOW(), INTERVAL 180 DAY));

INSERT INTO `crm_settings` (`setting_key`, `setting_value`) VALUES
('workspace_name', 'NexusCRM Enterprise'),
('currency_symbol', '$'),
('bi_refresh_seconds', '10'),
('fiscal_year_start', 'January'),
('default_owner_id', '1');

INSERT INTO `companies` (`id`, `name`, `industry`, `website`, `phone`, `email`, `address`, `city`, `country`, `annual_revenue`, `employee_count`, `description`, `owner_id`, `created_at`) VALUES
(1, 'Aether Dynamics Corp', 'Robotics & Automation', 'https://aetherdynamics.io', '+1 (415) 890-2100', 'contact@aetherdynamics.io', '450 Mission Street, Suite 900', 'San Francisco', 'United States', 48500000.00, 340, 'Autonomous industrial robotics and digital twin simulation solutions.', 1, DATE_SUB(NOW(), INTERVAL 270 DAY)),
(2, 'FinPulse Technologies', 'FinTech', 'https://finpulse.com', '+1 (212) 644-8820', 'enterprise@finpulse.com', '200 Liberty Street, Floor 18', 'New York', 'United States', 82000000.00, 520, 'Real-time treasury liquidity orchestration and cross-border payment rails.', 2, DATE_SUB(NOW(), INTERVAL 210 DAY)),
(3, 'Vanguard BioLabs', 'Healthcare & Biotech', 'https://vanguardbiolabs.org', '+1 (617) 502-7741', 'partners@vanguardbiolabs.org', '75 Binney Street', 'Cambridge', 'United States', 31000000.00, 190, 'AI-accelerated protein folding and clinical trial diagnostics.', 3, DATE_SUB(NOW(), INTERVAL 150 DAY)),
(4, 'Kestrel Cloud Systems', 'Cloud Infrastructure', 'https://kestrelcloud.dev', '+1 (206) 719-4410', 'hello@kestrelcloud.dev', '1100 2nd Avenue', 'Seattle', 'United States', 64000000.00, 410, 'Zero-trust edge Kubernetes orchestration and observability platform.', 1, DATE_SUB(NOW(), INTERVAL 95 DAY)),
(5, 'Solstice Energy Grid', 'Clean Energy', 'https://solsticegrid.com', '+1 (512) 904-3312', 'ops@solsticegrid.com', '600 Congress Avenue', 'Austin', 'United States', 53000000.00, 275, 'Distributed microgrid telemetry and utility battery dispatch software.', 2, DATE_SUB(NOW(), INTERVAL 45 DAY)),
(6, 'Meridian Logistics Group', 'Supply Chain', 'https://meridianfreight.com', '+1 (312) 488-9015', 'procurement@meridianfreight.com', '155 N Wacker Drive', 'Chicago', 'United States', 95000000.00, 780, 'Predictive cold-chain freight routing and customs automation.', 3, DATE_SUB(NOW(), INTERVAL 16 DAY));

INSERT INTO `contacts` (`id`, `first_name`, `last_name`, `email`, `phone`, `job_title`, `company_id`, `address`, `city`, `status`, `notes`, `owner_id`, `created_at`) VALUES
(1, 'Sophia', 'Chen', 'sophia.chen@aetherdynamics.io', '+1 (415) 890-2114', 'VP of Engineering', 1, '450 Mission Street', 'San Francisco', 'VIP', 'Key technical decision-maker for Q4 automation suite.', 1, DATE_SUB(NOW(), INTERVAL 260 DAY)),
(2, 'Liam', 'OConnor', 'liam.oconnor@aetherdynamics.io', '+1 (415) 890-2188', 'Director of Procurement', 1, '450 Mission Street', 'San Francisco', 'Active', 'Handles annual vendor renewals and SLA reviews.', 1, DATE_SUB(NOW(), INTERVAL 200 DAY)),
(3, 'Amara', 'Patel', 'amara.patel@finpulse.com', '+1 (212) 644-8855', 'Chief Technology Officer', 2, '200 Liberty Street', 'New York', 'VIP', 'Sponsored executive pilot; prefers concise ROI metrics.', 2, DATE_SUB(NOW(), INTERVAL 175 DAY)),
(4, 'Julian', 'Mercer', 'j.mercer@vanguardbiolabs.org', '+1 (617) 502-7790', 'Head of Data Platform', 3, '75 Binney Street', 'Cambridge', 'Active', 'Evaluating enterprise seat expansion.', 3, DATE_SUB(NOW(), INTERVAL 130 DAY)),
(5, 'Hannah', 'Lindqvist', 'hannah@kestrelcloud.dev', '+1 (206) 719-4429', 'SVP of Revenue Operations', 4, '1100 2nd Avenue', 'Seattle', 'VIP', 'Champion for multi-region deployment.', 1, DATE_SUB(NOW(), INTERVAL 82 DAY)),
(6, 'Devon', 'Brooks', 'dbrooks@kestrelcloud.dev', '+1 (206) 719-4491', 'Principal Solutions Architect', 4, '1100 2nd Avenue', 'Seattle', 'Active', 'Completed security & SOC2 architecture review.', 2, DATE_SUB(NOW(), INTERVAL 54 DAY)),
(7, 'Mateo', 'Silva', 'mateo.silva@solsticegrid.com', '+1 (512) 904-3340', 'Chief Operating Officer', 5, '600 Congress Avenue', 'Austin', 'VIP', 'Fast-tracking grid telemetry integration.', 2, DATE_SUB(NOW(), INTERVAL 24 DAY)),
(8, 'Claire', 'Beaumont', 'c.beaumont@meridianfreight.com', '+1 (312) 488-9062', 'VP of Digital Transformation', 6, '155 N Wacker Drive', 'Chicago', 'Active', 'Requested custom ERP connector scope.', 3, DATE_SUB(NOW(), INTERVAL 9 DAY)),
(9, 'Noah', 'Takahashi', 'ntakahashi@solsticegrid.com', '+1 (512) 904-3389', 'Lead Systems Engineer', 5, '600 Congress Avenue', 'Austin', 'Active', 'Primary sandbox API tester.', 4, DATE_SUB(NOW(), INTERVAL 3 DAY));

INSERT INTO `deals` (`id`, `title`, `company_id`, `contact_id`, `owner_id`, `value`, `stage`, `probability`, `expected_close_date`, `closed_at`, `lost_reason`, `description`, `created_at`) VALUES
(1, 'Aether Robotics Fleet Telemetry License', 1, 1, 1, 125000.00, 'Won', 100, DATE_SUB(CURDATE(), INTERVAL 145 DAY), DATE_SUB(NOW(), INTERVAL 145 DAY), NULL, 'Enterprise multi-plant telemetry license and onboarding.', DATE_SUB(NOW(), INTERVAL 190 DAY)),
(2, 'FinPulse Global Treasury Analytics Suite', 2, 3, 2, 185000.00, 'Won', 100, DATE_SUB(CURDATE(), INTERVAL 92 DAY), DATE_SUB(NOW(), INTERVAL 92 DAY), NULL, 'Full production rollout across NY and London desks.', DATE_SUB(NOW(), INTERVAL 140 DAY)),
(3, 'Vanguard Clinical Pipeline Automation', 3, 4, 3, 68000.00, 'Lost', 0, DATE_SUB(CURDATE(), INTERVAL 70 DAY), DATE_SUB(NOW(), INTERVAL 70 DAY), 'Budget deferred to next fiscal cycle', 'Lab data ingestion module; revisit in Q2.', DATE_SUB(NOW(), INTERVAL 115 DAY)),
(4, 'Kestrel Zero-Trust Observability Rollout', 4, 5, 1, 142000.00, 'Won', 100, DATE_SUB(CURDATE(), INTERVAL 38 DAY), DATE_SUB(NOW(), INTERVAL 38 DAY), NULL, '250-seat enterprise cluster monitoring contract.', DATE_SUB(NOW(), INTERVAL 80 DAY)),
(5, 'Solstice Microgrid Predictive Dispatch', 5, 7, 2, 160000.00, 'Negotiation', 80, DATE_ADD(CURDATE(), INTERVAL 12 DAY), NULL, NULL, 'Final redlines on MSA and uptime SLA.', DATE_SUB(NOW(), INTERVAL 26 DAY)),
(6, 'Aether Digital Twin Expansion Pack', 1, 2, 1, 94000.00, 'Proposal', 60, DATE_ADD(CURDATE(), INTERVAL 21 DAY), NULL, NULL, 'Adding 120 simulation seats for Munich R&D center.', DATE_SUB(NOW(), INTERVAL 19 DAY)),
(7, 'Meridian Cold-Chain Control Tower', 6, 8, 3, 210000.00, 'Qualified', 40, DATE_ADD(CURDATE(), INTERVAL 35 DAY), NULL, NULL, 'Discovery complete; technical workshop scheduled.', DATE_SUB(NOW(), INTERVAL 11 DAY)),
(8, 'FinPulse Risk Compliance Add-On', 2, 3, 2, 76000.00, 'Won', 100, DATE_SUB(CURDATE(), INTERVAL 6 DAY), DATE_SUB(NOW(), INTERVAL 6 DAY), NULL, 'Automated AML anomaly alerting expansion.', DATE_SUB(NOW(), INTERVAL 28 DAY)),
(9, 'Kestrel Developer Portal Integration', 4, 6, 1, 52000.00, 'New', 20, DATE_ADD(CURDATE(), INTERVAL 45 DAY), NULL, NULL, 'Initial scoping for self-serve developer billing.', DATE_SUB(NOW(), INTERVAL 4 DAY)),
(10, 'Vanguard Genomic Storage Connector', 3, 4, 3, 45000.00, 'Lost', 0, DATE_SUB(CURDATE(), INTERVAL 18 DAY), DATE_SUB(NOW(), INTERVAL 18 DAY), 'Selected internal open-source tooling', 'Small departmental pilot.', DATE_SUB(NOW(), INTERVAL 48 DAY));

INSERT INTO `leads` (`id`, `first_name`, `last_name`, `email`, `phone`, `company_name`, `job_title`, `source`, `status`, `priority`, `estimated_value`, `assigned_to`, `converted_contact_id`, `converted_deal_id`, `converted_at`, `notes`, `created_at`) VALUES
(1, 'Mateo', 'Silva', 'mateo.silva@solsticegrid.com', '+1 (512) 904-3340', 'Solstice Energy Grid', 'Chief Operating Officer', 'Referral', 'Converted', 'Urgent', 160000.00, 2, 7, 5, DATE_SUB(NOW(), INTERVAL 24 DAY), 'Referred by Kestrel executive board; converted to active deal.', DATE_SUB(NOW(), INTERVAL 32 DAY)),
(2, 'Claire', 'Beaumont', 'c.beaumont@meridianfreight.com', '+1 (312) 488-9062', 'Meridian Logistics Group', 'VP of Digital Transformation', 'Trade Show', 'Converted', 'High', 210000.00, 3, 8, 7, DATE_SUB(NOW(), INTERVAL 9 DAY), 'Met at SupplyChain Summit keynote booth.', DATE_SUB(NOW(), INTERVAL 15 DAY)),
(3, 'Vikram', 'Desai', 'vikram@orbitalfoundry.ai', '+1 (650) 312-7890', 'Orbital Foundry AI', 'Head of Infrastructure', 'LinkedIn', 'Qualified', 'Urgent', 135000.00, 1, NULL, NULL, NULL, 'Requested architecture walkthrough and pricing tier comparison.', DATE_SUB(NOW(), INTERVAL 12 DAY)),
(4, 'Rachel', 'Kowalski', 'rkowalski@northstarhealth.org', '+1 (312) 701-5523', 'NorthStar Health Network', 'Director of IT', 'Website', 'Contacted', 'High', 88000.00, 4, NULL, NULL, NULL, 'Downloaded HIPAA compliance whitepaper; discovery call booked.', DATE_SUB(NOW(), INTERVAL 7 DAY)),
(5, 'Lucas', 'Fernandez', 'lfernandez@veridianag.com', '+1 (515) 440-1922', 'Veridian Precision Ag', 'VP of Product', 'Paid Ads', 'New', 'Medium', 64000.00, 4, NULL, NULL, NULL, 'Inbound demo request from Google Search campaign.', DATE_SUB(NOW(), INTERVAL 4 DAY)),
(6, 'Nadia', 'Al-Mansoor', 'nadia@heliossemicon.com', '+1 (408) 622-9104', 'Helios Semiconductor', 'Director of Fab Analytics', 'Cold Outreach', 'Qualified', 'High', 175000.00, 2, NULL, NULL, NULL, 'Strong fit for real-time yield telemetry; ready for conversion.', DATE_SUB(NOW(), INTERVAL 2 DAY)),
(7, 'Owen', 'Pritchard', 'opritchard@cobaltretail.co', '+1 (646) 810-3391', 'Cobalt Retail Group', 'Operations Manager', 'Website', 'New', 'Low', 29000.00, 3, NULL, NULL, NULL, 'Evaluating starter tier for 15 regional stores.', DATE_SUB(NOW(), INTERVAL 1 DAY)),
(8, 'Tessa', 'Van Der Berg', 'tessa@nordicmaritime.no', '+47 21 55 88 10', 'Nordic Maritime Systems', 'Fleet Digital Lead', 'Partner', 'Contacted', 'Medium', 112000.00, 1, NULL, NULL, NULL, 'Co-sell introduction via European cloud partner.', DATE_SUB(NOW(), INTERVAL 42 DAY));

INSERT INTO `tasks` (`id`, `title`, `description`, `due_date`, `priority`, `status`, `assigned_to`, `contact_id`, `company_id`, `deal_id`, `completed_at`, `created_at`) VALUES
(1, 'Send redlined MSA & SLA appendix to Solstice', 'Incorporate 99.95% uptime credit clause reviewed by legal.', DATE_ADD(NOW(), INTERVAL 1 DAY), 'Urgent', 'In Progress', 2, 7, 5, 5, NULL, DATE_SUB(NOW(), INTERVAL 5 DAY)),
(2, 'Prepare custom cold-chain ROI deck for Meridian', 'Include benchmark savings from 3 enterprise freight deployments.', DATE_ADD(NOW(), INTERVAL 3 DAY), 'High', 'Pending', 3, 8, 6, 7, NULL, DATE_SUB(NOW(), INTERVAL 4 DAY)),
(3, 'Follow up on Aether Munich R&D seat quote', 'Confirm procurement PO timeline with Liam OConnor.', DATE_SUB(NOW(), INTERVAL 2 DAY), 'High', 'Pending', 1, 2, 1, 6, NULL, DATE_SUB(NOW(), INTERVAL 9 DAY)),
(4, 'Complete SOC2 Type II security questionnaire', 'Provide encrypted audit package to Devon Brooks.', DATE_SUB(NOW(), INTERVAL 1 DAY), 'Urgent', 'Pending', 2, 6, 4, 9, NULL, DATE_SUB(NOW(), INTERVAL 6 DAY)),
(5, 'Schedule executive kickoff with FinPulse Compliance', 'Align Q1 rollout milestones with Amara Patel.', DATE_SUB(NOW(), INTERVAL 4 DAY), 'Medium', 'Completed', 2, 3, 2, 8, DATE_SUB(NOW(), INTERVAL 4 DAY), DATE_SUB(NOW(), INTERVAL 12 DAY)),
(6, 'Deliver sandbox API credentials to Noah Takahashi', 'Provision staging tenant with sample telemetry streams.', DATE_SUB(NOW(), INTERVAL 2 DAY), 'Medium', 'Completed', 4, 9, 5, 5, DATE_SUB(NOW(), INTERVAL 2 DAY), DATE_SUB(NOW(), INTERVAL 5 DAY)),
(7, 'Quarterly executive business review with Sophia Chen', 'Review Q4 telemetry adoption metrics and expansion roadmap.', DATE_ADD(NOW(), INTERVAL 6 DAY), 'Medium', 'Pending', 1, 1, 1, 1, NULL, DATE_SUB(NOW(), INTERVAL 3 DAY));

INSERT INTO `activities` (`id`, `activity_type`, `subject`, `description`, `activity_date`, `duration_minutes`, `outcome`, `contact_id`, `company_id`, `deal_id`, `user_id`, `created_at`) VALUES
(1, 'Meeting', 'Executive Contract Negotiation Call', 'Reviewed final pricing tiers and multi-year volume discount with Mateo Silva.', DATE_SUB(NOW(), INTERVAL 1 DAY), 45, 'Verbal commitment reached', 7, 5, 5, 2, DATE_SUB(NOW(), INTERVAL 1 DAY)),
(2, 'Demo', 'Live Control Tower Architecture Demo', 'Demonstrated real-time shipment anomaly alerts to Meridian engineering team.', DATE_SUB(NOW(), INTERVAL 3 DAY), 60, 'Strong technical buy-in', 8, 6, 7, 3, DATE_SUB(NOW(), INTERVAL 3 DAY)),
(3, 'Call', 'Closing Call - FinPulse Risk Add-On', 'Finalized signature block and billing schedule with Amara Patel.', DATE_SUB(NOW(), INTERVAL 6 DAY), 25, 'Deal Won ($76,000)', 3, 2, 8, 2, DATE_SUB(NOW(), INTERVAL 6 DAY)),
(4, 'Email', 'Sent Digital Twin Expansion Proposal', 'Delivered formal commercial proposal for 120 Munich simulation seats.', DATE_SUB(NOW(), INTERVAL 10 DAY), 15, 'Proposal acknowledged', 2, 1, 6, 1, DATE_SUB(NOW(), INTERVAL 10 DAY)),
(5, 'Follow-up', 'Post-Deployment Health Check', 'Verified 99.99% ingestion stability across Kestrel production clusters.', DATE_SUB(NOW(), INTERVAL 18 DAY), 30, 'Customer satisfied; upsell identified', 5, 4, 4, 1, DATE_SUB(NOW(), INTERVAL 18 DAY)),
(6, 'Meeting', 'Q3 Treasury Analytics Kickoff', 'Onboarded 40 quantitative analysts onto FinPulse workspace.', DATE_SUB(NOW(), INTERVAL 45 DAY), 50, 'Onboarding completed ahead of schedule', 3, 2, 2, 2, DATE_SUB(NOW(), INTERVAL 45 DAY)),
(7, 'Call', 'Aether Robotics Initial Scoping', 'Mapped factory floor MQTT broker integration requirements.', DATE_SUB(NOW(), INTERVAL 110 DAY), 40, 'Qualified enterprise opportunity', 1, 1, 1, 1, DATE_SUB(NOW(), INTERVAL 110 DAY));

INSERT INTO `notes` (`id`, `title`, `content`, `contact_id`, `company_id`, `deal_id`, `user_id`, `is_pinned`, `created_at`) VALUES
(1, 'Solstice Negotiation Leverage Points', 'Mateo confirmed board approval is complete. Offering 60-day onboarding support unlocks signature before Friday.', 7, 5, 5, 2, 1, DATE_SUB(NOW(), INTERVAL 2 DAY)),
(2, 'Meridian ERP Integration Specs', 'Client runs SAP S/4HANA + custom Kafka event bus. Include our native Kafka connector in Phase 1 SOW.', 8, 6, 7, 3, 1, DATE_SUB(NOW(), INTERVAL 5 DAY)),
(3, 'Aether Global Expansion Roadmap', 'Sophia mentioned Stuttgart and Tokyo plants will evaluate telemetry standardization in Q3.', 1, 1, 6, 1, 0, DATE_SUB(NOW(), INTERVAL 14 DAY)),
(4, 'FinPulse Executive Stakeholder Map', 'Amara Patel (CTO) owns technical sign-off; CFO approval required only above $200k ACV.', 3, 2, 2, 2, 0, DATE_SUB(NOW(), INTERVAL 40 DAY));
