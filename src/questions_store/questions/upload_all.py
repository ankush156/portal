import os
import sys
import glob

# Add the parent directory to the path so we can import load_questions
parent_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
if parent_dir not in sys.path:
    sys.path.append(parent_dir)

import load_questions

def main():
    # Directory where this script is located
    current_dir = os.path.dirname(__file__)
    
    # Get all json files in this directory (sorted by name)
    json_files = sorted(glob.glob(os.path.join(current_dir, '*.json')))
    
    # Filter out skip files if any were generated previously
    json_files = [f for f in json_files if not f.endswith('_skip.json')]
    
    if not json_files:
        print("No JSON files found in this directory.")
        return

    print(f"Found {len(json_files)} JSON files to process.\n")

    total_inserted = 0
    total_skipped = 0
    total_questions = 0

    for index, json_file in enumerate(json_files, start=1):
        filename = os.path.basename(json_file)
        print("=" * 80)
        print(f"Processing File {index}/{len(json_files)}: {filename}")
        print("=" * 80)
        
        # Override the hardcoded paths in load_questions module
        load_questions.JSON_PATH = json_file
        skip_file_path = os.path.join(current_dir, f"{os.path.splitext(filename)[0]}_skip.json")
        load_questions.SKIP_PATH = skip_file_path
        
        try:
            # Call the load function
            res = load_questions.load_questions()
            if res:
                inserted, skipped, total = res
                total_inserted += inserted
                total_skipped += skipped
                total_questions += total
        except Exception as e:
            print(f"Error processing {filename}: {e}")
            
        print("\n")

    print("*" * 80)
    print("FINAL SUMMARY OVER ALL FILES")
    print("*" * 80)
    print(f"Total files processed : {len(json_files)}")
    print(f"Total questions found : {total_questions}")
    print(f"Total inserted        : {total_inserted}")
    print(f"Total skipped/failed  : {total_skipped}")
    print("*" * 80)

if __name__ == "__main__":
    main()
