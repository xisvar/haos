"""
Hostel Allocation Optimization System (HAOS)
A program that implements the HAOS scoring system to allocate limited hostel spaces to students
based on a fair, transparent, and gaming-resistant scoring system.
"""

import pandas as pd
import numpy as np
from typing import Dict, List, Optional, Tuple
import json
import os
import math
from datetime import datetime

class HAOSSystem:
    """
    Main class for the Hostel Allocation Optimization System (HAOS)
    """
    
    def __init__(self):
        """Initialize the HAOS system with default weights and settings"""
        # Standardized weights for scoring components
        self.weights = {
            "academic": 0.30,
            "extracurricular": 0.15,
            "university_representation": 0.10,
            "financial_need": 0.25,
            "disciplinary": 0.10,
            "proximity_priority": 0.10
        }
        
        # Validation that weights sum to 1.0
        assert abs(sum(self.weights.values()) - 1.0) < 0.00001, "Weights must sum to 1.0"
        
        # Total available hostel spaces
        self.available_spaces = 9000
        
        # Student database (would be replaced by actual database in production)
        self.students = pd.DataFrame()
        
        # Department average GPAs for normalization
        self.dept_averages = {}
        
        # Distance threshold for proximity calculation
        self.max_distance_threshold = 30  # km
        
    def load_data(self, student_data_file: str) -> None:
        """
        Load student data from file
        
        Args:
            student_data_file: Path to the CSV file containing student data
        """
        try:
            self.students = pd.read_csv(student_data_file)
            print(f"Loaded data for {len(self.students)} students")
            
            # Calculate department averages for GPA normalization
            self._calculate_dept_averages()
        except Exception as e:
            print(f"Error loading student data: {e}")
            raise
            
    def _calculate_dept_averages(self) -> None:
        """Calculate average CGPA for each department for normalization"""
        if 'department' in self.students.columns and 'cgpa' in self.students.columns:
            self.dept_averages = self.students.groupby('department')['cgpa'].mean().to_dict()
            
            # Calculate standard deviations for z-score normalization
            self.dept_std_devs = self.students.groupby('department')['cgpa'].std().to_dict()
            
            # Handle departments with only one student (std dev = 0)
            for dept in self.dept_std_devs:
                if self.dept_std_devs[dept] == 0 or pd.isna(self.dept_std_devs[dept]):
                    self.dept_std_devs[dept] = 1.0  # Avoid division by zero
    
    def normalize_zscore(self, value: float, mean: float, std_dev: float) -> float:
        """
        Normalize a value using z-score normalization
        
        Args:
            value: The value to normalize
            mean: The mean of the distribution
            std_dev: The standard deviation of the distribution
            
        Returns:
            Normalized value as a z-score, scaled to 0-1 range (capped at ±3 std devs)
        """
        if pd.isna(value) or pd.isna(mean) or pd.isna(std_dev) or std_dev == 0:
            return 0.5  # Default mid-range score if invalid inputs
            
        z_score = (value - mean) / std_dev
        # Convert z-score to 0-1 scale (capping at ±3 std devs)
        normalized = (min(3, max(-3, z_score)) + 3) / 6
        return normalized
    
    def normalize_minmax(self, value: float, min_val: float, max_val: float) -> float:
        """
        Normalize a value using min-max scaling
        
        Args:
            value: The value to normalize
            min_val: Minimum value in the range
            max_val: Maximum value in the range
            
        Returns:
            Normalized value in the 0-1 range
        """
        if pd.isna(value) or pd.isna(min_val) or pd.isna(max_val) or min_val == max_val:
            return 0.5  # Default mid-range score if invalid inputs
            
        normalized = (value - min_val) / (max_val - min_val)
        return min(1.0, max(0.0, normalized))
    
    def calculate_time_decay(self, years_ago: float, decay_factor: float = 0.3) -> float:
        """
        Calculate time decay factor for disciplinary infractions
        
        Args:
            years_ago: How many years ago the infraction occurred
            decay_factor: Controls the speed of decay (higher = faster decay)
            
        Returns:
            Decay factor between 0-1 (recent infractions closer to 1)
        """
        if pd.isna(years_ago):
            return 0.0
            
        return math.exp(-decay_factor * years_ago)
    
    def calculate_academic_score(self, student_id: int) -> float:
        """
        Calculate the academic performance score component (A)
        
        Args:
            student_id: The ID of the student
            
        Returns:
            Normalized academic score (0-1)
        """
        student = self.students[self.students['student_id'] == student_id].iloc[0]
        year = student.get('year', 1)
        
        if year == 1:
            # Year 1 Formula: A_year1 = 0.4·W + 0.3·J + 0.2·P + 0.1·T
            waec_score = student.get('waec_score', np.nan)
            jamb_score = student.get('jamb_score', np.nan)
            post_utme_score = student.get('post_utme_score', np.nan)
            transcript_score = student.get('high_school_transcript', np.nan)
            
            # Handle missing data by reweighting proportionally
            weights = {'waec': 0.4, 'jamb': 0.3, 'post_utme': 0.2, 'transcript': 0.1}
            scores = {'waec': waec_score, 'jamb': jamb_score, 
                      'post_utme': post_utme_score, 'transcript': transcript_score}
            
            # Filter out missing (NaN) values
            available_scores = {k: v for k, v in scores.items() if not pd.isna(v)}
            if not available_scores:
                return 0.5  # Default mid-range score if no data is available
            
            # Reweight proportionally
            total_weight = sum(weights[k] for k in available_scores.keys())
            academic_score = sum(scores[k] * (weights[k] / total_weight) for k in available_scores.keys())
            
            # Normalize to 0-1 scale (assuming input scores are already normalized)
            return min(1.0, max(0.0, academic_score))
            
        else:
            # Year 2+ Formula: A_year2 = 0.5·G + 0.2·L + 0.15·R + 0.15·C
            cgpa = student.get('cgpa', np.nan)
            level = student.get('year', 1)  # Using year as level
            credits_completed = student.get('credits_completed', np.nan)
            credits_required = student.get('credits_required', np.nan)
            
            # Calculate normalized CGPA (G) using z-score within department
            dept = student.get('department', '')
            if dept in self.dept_averages and not pd.isna(cgpa):
                dept_avg = self.dept_averages[dept]
                dept_std = self.dept_std_devs[dept]
                g_score = self.normalize_zscore(cgpa, dept_avg, dept_std)
            else:
                g_score = 0.5  # Default if no department data or CGPA
            
            # Level progression factor (L)
            max_level = 6  # Assuming maximum program length
            l_score = min(1.0, level / max_level)
            
            # Relative performance (R) - already calculated as part of normalized GPA
            r_score = g_score
            
            # Credit completion ratio (C)
            if not pd.isna(credits_completed) and not pd.isna(credits_required) and credits_required > 0:
                c_score = min(1.0, credits_completed / credits_required)
            else:
                c_score = 0.5  # Default if credit data is missing
            
            # Final academic score calculation
            academic_score = 0.5 * g_score + 0.2 * l_score + 0.15 * r_score + 0.15 * c_score
            return min(1.0, max(0.0, academic_score))
    
    def calculate_extracurricular_score(self, student_id: int) -> float:
        """
        Calculate the extracurricular achievement score component (E)
        
        Args:
            student_id: The ID of the student
            
        Returns:
            Normalized extracurricular score (0-1)
        """
        # Formula: E = 0.3·V + 0.3·Q + 0.2·C + 0.2·O
        student = self.students[self.students['student_id'] == student_id].iloc[0]
        
        # Get up to 3 extracurricular activities
        activities = []
        for i in range(1, 4):  # Check for 3 activities
            if f'activity_{i}_verified' in student:
                activity = {
                    'verified': student.get(f'activity_{i}_verified', 0),
                    'quality': student.get(f'activity_{i}_quality', 0),
                    'consistency': student.get(f'activity_{i}_consistency', 0),
                    'recognition': student.get(f'activity_{i}_recognition', 0)
                }
                # Validate that all required fields have values
                if not pd.isna(activity['verified']) and not pd.isna(activity['quality']) and \
                   not pd.isna(activity['consistency']) and not pd.isna(activity['recognition']):
                    activities.append(activity)
        
        if not activities:
            return 0.0  # No extracurricular activities
        
        # Calculate score for each activity
        activity_scores = []
        for activity in activities:
            score = (0.3 * activity['verified'] + 
                     0.3 * activity['quality'] + 
                     0.2 * activity['consistency'] + 
                     0.2 * activity['recognition'])
            activity_scores.append(score)
        
        # Take the average of the top 3 activities (or fewer if less than 3 provided)
        return min(1.0, max(0.0, sum(activity_scores) / len(activity_scores)))
    
    def calculate_university_representation_score(self, student_id: int) -> float:
        """
        Calculate the university representation score component (R)
        
        Args:
            student_id: The ID of the student
            
        Returns:
            Normalized university representation score (0-1)
        """
        # Formula: R = 0.4·L + 0.3·P + 0.3·V
        student = self.students[self.students['student_id'] == student_id].iloc[0]
        
        # Level of representation (L)
        rep_level = student.get('representation_level', '')
        level_scores = {
            'international': 1.0,
            'national': 0.8,
            'regional': 0.6,
            'university': 0.4,
            'departmental': 0.2,
            '': 0.0  # Default for no representation
        }
        l_score = level_scores.get(rep_level.lower() if isinstance(rep_level, str) else '', 0.0)
        
        # Prestige of event/platform (P)
        p_score = student.get('event_prestige', 0.0)
        if pd.isna(p_score):
            p_score = 0.0
        
        # Verification strength (V)
        v_score = student.get('representation_verification', 0.0)
        if pd.isna(v_score):
            v_score = 0.0
        
        # Final representation score
        rep_score = 0.4 * l_score + 0.3 * p_score + 0.3 * v_score
        return min(1.0, max(0.0, rep_score))
    
    def calculate_financial_need_score(self, student_id: int) -> float:
        """
        Calculate the financial need index score component (F)
        
        Args:
            student_id: The ID of the student
            
        Returns:
            Normalized financial need score (0-1)
        """
        # Formula: F = 0.3·I + 0.25·S + 0.2·D + 0.15·B + 0.1·O
        student = self.students[self.students['student_id'] == student_id].iloc[0]
        
        # Income/socioeconomic indicator (I)
        i_score = student.get('income_indicator', 0.5)
        if pd.isna(i_score):
            i_score = 0.5  # Default mid-range if missing
        
        # Scholarship/bursary status (S)
        s_score = student.get('scholarship_status', 0.0)
        if pd.isna(s_score):
            s_score = 0.0  # Default to no scholarship if missing
        
        # Distance from home (D)
        d_score = student.get('distance_from_home_normalized', 0.5)
        if pd.isna(d_score):
            d_score = 0.5  # Default mid-range if missing
        
        # Number of dependents/burden (B)
        b_score = student.get('dependents_burden', 0.0)
        if pd.isna(b_score):
            b_score = 0.0  # Default to no dependents if missing
        
        # Other hardship factors (O)
        o_score = student.get('other_hardship', 0.0)
        if pd.isna(o_score):
            o_score = 0.0  # Default to no hardship if missing
        
        # Final financial need score
        need_score = 0.3 * i_score + 0.25 * s_score + 0.2 * d_score + 0.15 * b_score + 0.1 * o_score
        return min(1.0, max(0.0, need_score))
    
    def calculate_disciplinary_score(self, student_id: int) -> float:
        """
        Calculate the disciplinary record index score component (D)
        
        Args:
            student_id: The ID of the student
            
        Returns:
            Normalized disciplinary score (0-1), higher is better (fewer infractions)
        """
        # Formula: D = 1 - (S·F·T)
        student = self.students[self.students['student_id'] == student_id].iloc[0]
        
        # For new students, start with a slight disadvantage compared to clean records
        if student.get('is_new_student', False):
            return 0.9
        
        # Severity of infractions (S)
        severity = student.get('infraction_severity', 0.0)
        if pd.isna(severity):
            severity = 0.0
        
        # Frequency modifier (F)
        infraction_count = student.get('infraction_count', 0)
        if pd.isna(infraction_count):
            infraction_count = 0
        frequency = 1.0 if infraction_count == 0 else min(2.0, 1.0 + 0.2 * (infraction_count - 1))
        
        # Time decay factor (T)
        # Calculate decay based on years since most recent infraction
        years_since_infraction = student.get('years_since_infraction', np.inf)
        if pd.isna(years_since_infraction):
            time_factor = 0.0  # No time factor if no infraction or missing data
        else:
            time_factor = self.calculate_time_decay(years_since_infraction)
        
        # Final disciplinary score (higher is better - fewer infractions)
        disc_score = 1.0 - (severity * frequency * time_factor)
        return min(1.0, max(0.0, disc_score))
    
    def calculate_proximity_priority_score(self, student_id: int) -> float:
        """
        Calculate the proximity/priority factor score component (P)
        
        Args:
            student_id: The ID of the student
            
        Returns:
            Normalized proximity/priority score (0-1)
        """
        # Formula: P = max(P_distance, P_priority)
        student = self.students[self.students['student_id'] == student_id].iloc[0]
        
        # Distance-based score
        distance_km = student.get('distance_from_campus', 0.0)
        if pd.isna(distance_km):
            distance_km = 0.0
        
        # Correct implementation: min(1.0, distance_km / max_distance)
        p_distance = min(1.0, distance_km / self.max_distance_threshold)
        
        # Priority categories
        has_disability = student.get('has_disability', False)
        extraordinary_distance = student.get('extraordinary_distance', False)
        medical_needs = student.get('medical_needs', False)
        special_case = student.get('special_case', False)
        
        # Calculate priority score
        p_priority = 0.0
        if has_disability:
            p_priority = 1.0
        elif extraordinary_distance or medical_needs:
            p_priority = 0.8
        elif special_case:
            p_priority = student.get('special_case_score', 0.0)
            if pd.isna(p_priority):
                p_priority = 0.0
        
        # Final proximity/priority score (take the maximum)
        return min(1.0, max(0.0, max(p_distance, p_priority)))
    
    def calculate_haos_score(self, student_id: int) -> float:
        """
        Calculate the overall HAOS score for a student
        
        Args:
            student_id: The ID of the student
            
        Returns:
            The overall HAOS score (0-1)
        """
        # Calculate individual component scores
        academic_score = self.calculate_academic_score(student_id)
        extracurricular_score = self.calculate_extracurricular_score(student_id)
        representation_score = self.calculate_university_representation_score(student_id)
        financial_need_score = self.calculate_financial_need_score(student_id)
        disciplinary_score = self.calculate_disciplinary_score(student_id)
        proximity_score = self.calculate_proximity_priority_score(student_id)
        
        # Apply weights to calculate overall score
        haos_score = (
            self.weights["academic"] * academic_score +
            self.weights["extracurricular"] * extracurricular_score +
            self.weights["university_representation"] * representation_score +
            self.weights["financial_need"] * financial_need_score +
            self.weights["disciplinary"] * disciplinary_score +
            self.weights["proximity_priority"] * proximity_score
        )
        
        # Store component scores for transparency
        score_components = {
            "academic": academic_score,
            "extracurricular": extracurricular_score,
            "university_representation": representation_score,
            "financial_need": financial_need_score,
            "disciplinary": disciplinary_score,
            "proximity_priority": proximity_score,
            "overall": haos_score
        }
        
        # Add the component scores to the student record for transparency
        student_index = self.students[self.students['student_id'] == student_id].index[0]
        for component, score in score_components.items():
            self.students.at[student_index, f'score_{component}'] = score
        
        return haos_score
    
    def calculate_all_scores(self) -> None:
        """Calculate HAOS scores for all students in the database"""
        for student_id in self.students['student_id'].unique():
            self.calculate_haos_score(student_id)
    
    def allocate_hostels(self) -> pd.DataFrame:
        """
        Allocate hostel spaces based on HAOS scores
        
        Returns:
            DataFrame of allocated students with their scores
        """
        # Calculate scores for all students if not already calculated
        if 'score_overall' not in self.students.columns:
            self.calculate_all_scores()
        
        # Sort students by overall score in descending order
        sorted_students = self.students.sort_values(by='score_overall', ascending=False)
        
        # Allocate hostels to top-scoring students up to available spaces
        sorted_students['allocated'] = False
        sorted_students.loc[sorted_students.index[:self.available_spaces], 'allocated'] = True
        
        # Return the allocation results
        return sorted_students
    
    def get_student_score_breakdown(self, student_id: int) -> Dict[str, float]:
        """
        Get a detailed breakdown of a student's scores for transparency
        
        Args:
            student_id: The ID of the student
            
        Returns:
            Dictionary with component scores and overall score
        """
        student = self.students[self.students['student_id'] == student_id]
        if len(student) == 0:
            return {"error": "Student not found"}
        
        # Calculate scores if not already calculated
        if 'score_overall' not in student.columns:
            self.calculate_haos_score(student_id)
            student = self.students[self.students['student_id'] == student_id]
        
        # Extract score components
        score_components = {
            "academic": student['score_academic'].iloc[0],
            "extracurricular": student['score_extracurricular'].iloc[0],
            "university_representation": student['score_university_representation'].iloc[0],
            "financial_need": student['score_financial_need'].iloc[0],
            "disciplinary": student['score_disciplinary'].iloc[0],
            "proximity_priority": student['score_proximity_priority'].iloc[0],
            "overall": student['score_overall'].iloc[0],
            "allocated": bool(student['allocated'].iloc[0]) if 'allocated' in student.columns else None
        }
        
        # Add weighted scores for clarity
        weighted_components = {}
        for component, score in score_components.items():
            if component in self.weights:
                weighted_components[f"weighted_{component}"] = score * self.weights[component]
        
        return {**score_components, **weighted_components}
    
    def export_results(self, output_file: str) -> None:
        """
        Export allocation results to a CSV file
        
        Args:
            output_file: Path to the output CSV file
        """
        # Make sure we have allocation results
        if 'allocated' not in self.students.columns:
            self.allocate_hostels()
        
        # Select relevant columns for export
        export_columns = ['student_id', 'name', 'department', 'year', 
                          'score_overall', 'allocated']
        
        # Add component scores for transparency
        component_columns = [col for col in self.students.columns if col.startswith('score_') and col != 'score_overall']
        export_columns.extend(component_columns)
        
        # Export to CSV
        self.students[export_columns].to_csv(output_file, index=False)
        print(f"Results exported to {output_file}")
    
    def run_statistical_analysis(self) -> Dict[str, any]:
        """
        Run statistical analysis on allocation results for auditing and transparency
        
        Returns:
            Dictionary with statistical analysis results
        """
        if 'allocated' not in self.students.columns:
            self.allocate_hostels()
        
        allocated = self.students[self.students['allocated'] == True]
        not_allocated = self.students[self.students['allocated'] == False]
        
        analysis = {
            "total_students": len(self.students),
            "total_allocated": len(allocated),
            "allocation_percentage": len(allocated) / len(self.students) * 100,
            "average_score_allocated": allocated['score_overall'].mean(),
            "average_score_not_allocated": not_allocated['score_overall'].mean(),
            "min_score_allocated": allocated['score_overall'].min(),
            "max_score_not_allocated": not_allocated['score_overall'].max(),
            "cutoff_score": allocated['score_overall'].min(),
            "department_allocation": allocated.groupby('department').size().to_dict(),
            "year_allocation": allocated.groupby('year').size().to_dict()
        }
        
        # Component score analysis
        for component in ['academic', 'extracurricular', 'university_representation', 
                          'financial_need', 'disciplinary', 'proximity_priority']:
            analysis[f"avg_{component}_allocated"] = allocated[f'score_{component}'].mean()
            analysis[f"avg_{component}_not_allocated"] = not_allocated[f'score_{component}'].mean()
        
        return analysis

    def save_system_state(self, filepath: str) -> None:
        """
        Save the current system state for later auditing
        
        Args:
            filepath: Path to save the system state
        """
        state = {
            "timestamp": datetime.now().isoformat(),
            "weights": self.weights,
            "available_spaces": self.available_spaces,
            "max_distance_threshold": self.max_distance_threshold,
            "dept_averages": self.dept_averages,
            "dept_std_devs": self.dept_std_devs,
            "allocation_results": {
                "total_students": len(self.students),
                "total_allocated": len(self.students[self.students.get('allocated', False) == True]),
                "cutoff_score": float(self.students[self.students.get('allocated', False) == True]['score_overall'].min())
                if 'allocated' in self.students.columns and 'score_overall' in self.students.columns
                and len(self.students[self.students.get('allocated', False) == True]) > 0 else None
            }
        }
        
        with open(filepath, 'w') as f:
            json.dump(state, f, indent=2)
        
        print(f"System state saved to {filepath}")

    def load_system_state(self, filepath: str) -> None:
        """
        Load a previously saved system state
        
        Args:
            filepath: Path to the saved system state
        """
        with open(filepath, 'r') as f:
            state = json.load(f)
        
        self.weights = state.get("weights", self.weights)
        self.available_spaces = state.get("available_spaces", self.available_spaces)
        self.max_distance_threshold = state.get("max_distance_threshold", self.max_distance_threshold)
        self.dept_averages = state.get("dept_averages", self.dept_averages)
        self.dept_std_devs = state.get("dept_std_devs", self.dept_std_devs)
        
        print(f"System state loaded from {filepath}")

    def detect_anomalies(self) -> pd.DataFrame:
        """
        Detect potential anomalies or gaming attempts in student data
        
        Returns:
            DataFrame with flagged potential anomalies
        """
        if 'score_overall' not in self.students.columns:
            self.calculate_all_scores()
        
        anomalies = []
        
        # Check for statistical outliers in component scores
        components = ['academic', 'extracurricular', 'university_representation', 
                      'financial_need', 'disciplinary', 'proximity_priority']
        
        for component in components:
            score_col = f'score_{component}'
            if score_col in self.students.columns:
                mean = self.students[score_col].mean()
                std = self.students[score_col].std()
                
                # Flag students with component scores > 3 standard deviations from mean
                outliers = self.students[abs(self.students[score_col] - mean) > 3 * std]
                for _, student in outliers.iterrows():
                    anomalies.append({
                        'student_id': student['student_id'],
                        'name': student.get('name', 'Unknown'),
                        'anomaly_type': f'Statistical outlier in {component}',
                        'score': student[score_col],
                        'mean': mean,
                        'std_dev': std
                    })
        
        # Check for inconsistency between related components
        # Example: High financial need but high socioeconomic indicators
        inconsistent = self.students[
            (self.students['score_financial_need'] > 0.8) & 
            (self.students['income_indicator'] < 0.3)
        ]
        
        for _, student in inconsistent.iterrows():
            anomalies.append({
                'student_id': student['student_id'],
                'name': student.get('name', 'Unknown'),
                'anomaly_type': 'Inconsistent financial indicators',
                'financial_need_score': student['score_financial_need'],
                'income_indicator': student['income_indicator']
            })
        
        # Return anomalies as DataFrame
        return pd.DataFrame(anomalies)


class HAOSDataGenerator:
    """
    Utility class to generate synthetic student data for testing the HAOS system
    """
    
    def __init__(self, num_students: int = 1000):
        """
        Initialize the data generator
        
        Args:
            num_students: Number of students to generate
        """
        self.num_students = num_students
        self.departments = [
            'Computer Science', 'Electrical Engineering', 'Mechanical Engineering',
            'Civil Engineering', 'Chemical Engineering', 'Mathematics', 'Physics',
            'Economics', 'Business Administration', 'Psychology', 'Medicine',
            'Law', 'English', 'History', 'Sociology', 'Political Science'
        ]
        
    def generate_data(self) -> pd.DataFrame:
        """
        Generate synthetic student data
        
        Returns:
            DataFrame with synthetic student data
        """
        np.random.seed(42)  # For reproducible results
        
        data = []
        for i in range(1, self.num_students + 1):
            student_id = i
            name = f"Student_{i}"
            department = np.random.choice(self.departments)
            year = np.random.randint(1, 6)  # Years 1-5
            
            # Basic student info
            student = {
                'student_id': student_id,
                'name': name,
                'department': department,
                'year': year,
                'is_new_student': (year == 1)
            }
            
            # Year 1 specific data
            if year == 1:
                student.update({
                    'waec_score': np.random.uniform(0.6, 1.0),
                    'jamb_score': np.random.uniform(0.5, 1.0),
                    'post_utme_score': np.random.uniform(0.5, 1.0),
                    'high_school_transcript': np.random.uniform(0.6, 1.0)
                })
            # Year 2+ specific data
            else:
                # Base CGPA with some departmental variation
                base_cgpa = 2.0 + np.random.beta(5, 2) * 3.0  # Between 2.0 and 5.0, skewed toward higher values
                dept_factor = {'Computer Science': 0.1, 'Mathematics': -0.1}.get(department, 0)
                student.update({
                    'cgpa': min(5.0, max(1.0, base_cgpa + dept_factor)),
                    'credits_completed': (year - 1) * 30 + np.random.randint(-5, 6),
                    'credits_required': year * 30
                })
            
            # Extracurricular activities (up to 3)
            num_activities = np.random.randint(0, 4)  # 0-3 activities
            for j in range(1, num_activities + 1):
                student.update({
                    f'activity_{j}_verified': np.random.uniform(0.7, 1.0),
                    f'activity_{j}_quality': np.random.uniform(0.3, 1.0),
                    f'activity_{j}_consistency': np.random.uniform(0.4, 1.0),
                    f'activity_{j}_recognition': np.random.uniform(0.0, 1.0)
                })
            
            # University representation
            rep_chance = np.random.random()
            if rep_chance > 0.8:  # 20% of students have some representation
                rep_levels = ['departmental', 'university', 'regional', 'national', 'international']
                prob_weights = [0.5, 0.3, 0.1, 0.07, 0.03]  # Higher levels are rarer
                student.update({
                    'representation_level': np.random.choice(rep_levels, p=prob_weights),
                    'event_prestige': np.random.uniform(0.3, 1.0),
                    'representation_verification': np.random.uniform(0.7, 1.0)
                })
            
            # Financial need
            income_level = np.random.beta(2, 5)  # Skewed toward lower incomes (0=poor, 1=rich)
            scholarship = np.random.random() < 0.15  # 15% have scholarships
            distance = np.random.exponential(15)  # Distance from home in km, mean of 15km
            dependents = np.random.randint(0, 5)  # 0-4 dependents
            hardship = np.random.random() < 0.1  # 10% have additional hardships
            
            student.update({
                'income_indicator': 1 - income_level,  # Invert so higher value = more need
                'scholarship_status': 1.0 if scholarship else 0.0,
                'distance_from_home_normalized': min(1.0, distance / 50),  # Normalize to 0-1
                'dependents_burden': min(1.0, dependents / 4),  # Normalize to 0-1
                'other_hardship': 0.8 if hardship else 0.0
            })
            
            # Disciplinary record
            has_infraction = np.random.random() < 0.1  # 10% have infractions
            if has_infraction:
                num_infractions = np.random.randint(1, 4)  # 1-3 infractions
                severity = np.random.uniform(0.1, 0.8)  # Severity of worst infraction
                recency = np.random.uniform(0.2, 1.0)  # How recent (1.0 = very recent)
                
                student.update({
                    'infraction_count': num_infractions,
                    'infraction_severity': severity,
                    'infraction_recency': recency
                })
            else:
                student.update({
                    'infraction_count': 0,
                    'infraction_severity': 0.0,
                    'infraction_recency': 0.0
                })
            
            # Proximity/priority
            distance_to_campus = np.random.exponential(10)  # Distance to campus in km
            has_disability = np.random.random() < 0.02  # 2% have disabilities
            medical_needs = np.random.random() < 0.05  # 5% have medical needs
            extraordinary_distance = distance_to_campus > 50  # Extraordinary distance
            
            student.update({
                'distance_from_campus': distance_to_campus,
                'has_disability': has_disability,
                'medical_needs': medical_needs,
                'extraordinary_distance': extraordinary_distance
            })
            
            data.append(student)
        
        # Convert to DataFrame
        df = pd.DataFrame(data)
        return df
    
    def save_to_csv(self, df: pd.DataFrame, output_file: str) -> None:
        """
        Save the generated DataFrame to a CSV file.

        Args:
            df: DataFrame to save
            output_file: Path to the output CSV file
        """
        # Ensure the directory exists
        dir_name = os.path.dirname(output_file)
        if dir_name and not os.path.exists(dir_name):
            os.makedirs(dir_name)
        df.to_csv(output_file, index=False)
        print(f"Synthetic data saved to {output_file}")

    
class HAOSApp:
    """
    Main application class for the HAOS system 
    Handles user interaction, data loading, and output generation
    """
    
    def __init__(self):
        """Initialize the HAOS application"""
        self.haos_system = HAOSSystem()
        self.current_data_file = None
        
    def load_data(self, data_file: str) -> bool:
        """
        Load student data from file
        
        Args:
            data_file: Path to the CSV file containing student data
            
        Returns:
            True if data was loaded successfully, False otherwise
        """
        try:
            self.haos_system.load_data(data_file)
            self.current_data_file = data_file
            return True
        except Exception as e:
            print(f"Error loading data: {e}")
            return False
    
    def generate_test_data(self, num_students: int, output_file: str) -> None:
        """
        Generate synthetic test data
        
        Args:
            num_students: Number of students to generate
            output_file: Path to save the generated data
        """
        generator = HAOSDataGenerator(num_students)
        data = generator.generate_data()
        generator.save_to_csv(data, output_file)
        
        # Automatically load the generated data
        self.load_data(output_file)
    
    def run_allocation(self) -> pd.DataFrame:
        """
        Run the hostel allocation process
        
        Returns:
            DataFrame with allocation results
        """
        if self.haos_system.students.empty:
            print("No student data loaded. Please load data first.")
            return pd.DataFrame()
        
        # Calculate scores and allocate hostels
        results = self.haos_system.allocate_hostels()
        
        # Print summary statistics
        allocated = results[results['allocated'] == True]
        print(f"\nAllocation completed:")
        print(f"  Total students: {len(results)}")
        print(f"  Available spaces: {self.haos_system.available_spaces}")
        print(f"  Students allocated: {len(allocated)}")
        print(f"  Allocation rate: {len(allocated) / len(results):.2%}")
        print(f"  Minimum score for allocation: {allocated['score_overall'].min():.4f}")
        
        return results
    
    def export_results(self, output_file: str) -> None:
        """
        Export allocation results to CSV
        
        Args:
            output_file: Path to save the results
        """
        self.haos_system.export_results(output_file)
    
    def get_student_details(self, student_id: int) -> None:
        """
        Display detailed information about a specific student
        
        Args:
            student_id: ID of the student to display
        """
        breakdown = self.haos_system.get_student_score_breakdown(student_id)
        
        if "error" in breakdown:
            print(f"Error: {breakdown['error']}")
            return
        
        # Get basic student info
        student = self.haos_system.students[self.haos_system.students['student_id'] == student_id].iloc[0]
        name = student.get('name', f"Student {student_id}")
        dept = student.get('department', 'Unknown Department')
        year = student.get('year', 0)
        
        print(f"\nStudent Details: {name} (ID: {student_id})")
        print(f"Department: {dept}, Year: {year}")
        print("\nScore Breakdown:")
        
        # Display component scores
        components = [
            ("Academic", "academic"),
            ("Extracurricular", "extracurricular"),
            ("University Representation", "university_representation"),
            ("Financial Need", "financial_need"),
            ("Disciplinary Record", "disciplinary"),
            ("Proximity/Priority", "proximity_priority")
        ]
        
        for label, key in components:
            score = breakdown[key]
            weight = self.haos_system.weights[key]
            weighted = score * weight
            print(f"  {label}: {score:.4f} × {weight:.2f} = {weighted:.4f}")
        
        # Display overall score and allocation status
        print(f"\nOverall HAOS Score: {breakdown['overall']:.4f}")
        
        if breakdown['allocated'] is not None:
            status = "ALLOCATED" if breakdown['allocated'] else "NOT ALLOCATED"
            print(f"Allocation Status: {status}")
    
    def update_weights(self, weights: Dict[str, float]) -> None:
        """
        Update the component weights
        
        Args:
            weights: Dictionary with new weights for components
        """
        # Validate weights sum to 1.0
        if abs(sum(weights.values()) - 1.0) > 0.0001:
            print("Error: Weights must sum to 1.0")
            return
        
        # Update weights
        self.haos_system.weights = weights
        print("Weights updated successfully.")
    
    def run_anomaly_detection(self) -> None:
        """Run anomaly detection and display results"""
        anomalies = self.haos_system.detect_anomalies()
        
        if len(anomalies) == 0:
            print("No anomalies detected.")
            return
        
        print(f"\nPotential Anomalies Detected ({len(anomalies)} total):")
        for i, anomaly in anomalies.iterrows():
            print(f"  Student {anomaly['student_id']} ({anomaly['name']}): {anomaly['anomaly_type']}")
    
    def run_statistical_analysis(self) -> None:
        """Run statistical analysis and display results"""
        analysis = self.haos_system.run_statistical_analysis()
        
        print("\nStatistical Analysis:")
        print(f"  Total Students: {analysis['total_students']}")
        print(f"  Total Allocated: {analysis['total_allocated']} ({analysis['allocation_percentage']:.2f}%)")
        print(f"  Cutoff Score: {analysis['cutoff_score']:.4f}")
        print("\nAverage Scores (Allocated vs. Not Allocated):")
        
        components = [
            ("Overall", ""),
            ("Academic", "academic"),
            ("Extracurricular", "extracurricular"),
            ("University Representation", "university_representation"),
            ("Financial Need", "financial_need"),
            ("Disciplinary", "disciplinary"),
            ("Proximity/Priority", "proximity_priority")
        ]
        
        for label, key in components:
            if key == "":
                allocated_avg = analysis['average_score_allocated']
                not_allocated_avg = analysis['average_score_not_allocated']
            else:
                allocated_avg = analysis[f'avg_{key}_allocated']
                not_allocated_avg = analysis[f'avg_{key}_not_allocated']
            
            print(f"  {label}: {allocated_avg:.4f} vs {not_allocated_avg:.4f}")
    
    def save_state(self, filepath: str) -> None:
        """
        Save the current system state
        
        Args:
            filepath: Path to save the state
        """
        self.haos_system.save_system_state(filepath)
    
    def load_state(self, filepath: str) -> None:
        """
        Load a previously saved system state
        
        Args:
            filepath: Path to the saved state
        """
        self.haos_system.load_system_state(filepath)
    
    def run_interactive_menu(self) -> None:
        """Run an interactive menu for the HAOS system"""
        options = {
            "1": "Load student data",
            "2": "Generate test data",
            "3": "Run allocation process",
            "4": "View allocation statistics",
            "5": "View student details",
            "6": "Export allocation results",
            "7": "Run anomaly detection",
            "8": "Save system state",
            "9": "Load system state",
            "10": "Update component weights",
            "0": "Exit"
        }
        while True:
            print("\n" + "="*60)
            print(" Hostel Allocation Optimization System (HAOS) ".center(60, '='))
            print("="*60)
            
            # Display data file status
            if self.current_data_file:
                students_count = len(self.haos_system.students)
                print(f"Current data: {self.current_data_file} ({students_count} students)")
            else:
                print("No data loaded")
            
            print("\nOptions:")
            for key, value in options.items():
                print(f"  {key}. {value}")
            
            choice = input("\nEnter your choice: ")
            
            if choice == "0":
                print("Exiting HAOS. Goodbye!")
                break
            elif choice == "1":
                data_file = input("Enter data file path: ")
                self.load_data(data_file)
            elif choice == "2":
                try:
                    num_students = int(input("Enter number of students to generate: "))
                    output_file = input("Enter output file path: ")
                    self.generate_test_data(num_students, output_file)
                except ValueError:
                    print("Invalid number of students.")
            elif choice == "3":
                self.run_allocation()
            elif choice == "4":
                self.run_statistical_analysis()
            elif choice == "5":
                try:
                    student_id = int(input("Enter student ID: "))
                    self.get_student_details(student_id)
                except ValueError:
                    print("Invalid student ID.")
            elif choice == "6":
                output_file = input("Enter output file path: ")
                self.export_results(output_file)
            elif choice == "7":
                self.run_anomaly_detection()
            elif choice == "8":
                filepath = input("Enter file path to save state: ")
                self.save_state(filepath)
            elif choice == "9":
                filepath = input("Enter file path to load state: ")
                self.load_state(filepath)
            elif choice == "10":
                print("Current weights:")
                for component, weight in self.haos_system.weights.items():
                    print(f"  {component}: {weight:.2f}")
                    
                print("\nEnter new weights (must sum to 1.0):")
                new_weights = {}
                for component in self.haos_system.weights.keys():
                    try:
                        new_weights[component] = float(input(f"  {component}: "))
                    except ValueError:
                        print(f"Invalid value for {component}. Using current value.")
                        new_weights[component] = self.haos_system.weights[component]
                
                self.update_weights(new_weights)
            else:
                print("Invalid choice. Please try again.")


def main():
    """Main function to run the HAOS application"""
    print("\nWelcome to the Hostel Allocation Optimization System (HAOS)")
    print("-----------------------------------------------------------")
    
    app = HAOSApp()
    
    # Command-line arguments handling could be added here
    
    # Start the interactive menu
    app.run_interactive_menu()

if __name__ == "__main__":
    main()
